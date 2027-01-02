//! Mac process command lines read from the kernel, without starting ps(1).
//!
//! Right after a restart or under heavy load a new ps can outlast the second an
//! inspection may take, or fail to start at all. A tracker that stopped is then
//! never restarted, and a start that worked looks failed. These are the calls ps
//! makes itself, minus the new process.
//!
//! `None` means the answer is unknown and ps must decide: an unreadable process
//! is never reported as gone. ps is set-uid root, so it can also read other
//! accounts' processes, which these calls cannot. The tracker's own checks use
//! the same rules in `services/tracker-python/app/macos_process_table.py`.
use std::{
    io,
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

const ARGUMENTS_LIMIT: usize = 1 << 20;
// A process replacing its image or exiting is unreadable for a moment.
const TRANSIENT_RETRIES: usize = 10;
const TRANSIENT_WAIT: Duration = Duration::from_millis(5);
/// Together with the one-second ps fallback this stays inside the app's
/// two-second exit budget for an inspection in flight.
pub(super) const NATIVE_TIMEOUT: Duration = Duration::from_millis(500);
// Reading arguments waits for the target's memory. A reader stuck there cannot
// be cancelled, so stop adding readers and let ps answer instead.
const MAX_READERS: usize = 4;
static READERS: AtomicUsize = AtomicUsize::new(0);

/// `proc_bsdshortinfo` from the macOS SDK's sys/proc_info.h. Unlike the full
/// record, the kernel also gives it for other accounts' processes.
#[repr(C)]
struct ShortInfo {
    pid: u32,
    ppid: u32,
    pgid: u32,
    status: u32,
    comm: [u8; 16],
    flags: u32,
    uid: u32,
    _other_ids: [u32; 5],
    _reserved: u32,
}
const PROC_PIDT_SHORTBSDINFO: libc::c_int = 13;

#[derive(Debug, Eq, PartialEq)]
pub(super) enum Inspected {
    Command(String),
    /// The process is gone, or is another account's and cannot be a tracker.
    NotTracker,
}

struct Process {
    uid: u32,
    name: String,
}

struct Unknown;

/// Kernel reads behind a seam, so tests can make a live process unreadable.
trait Kernel {
    fn pids(&self) -> Option<Vec<u32>>;
    /// `Ok(None)` only when the process is gone or a zombie.
    fn process(&self, pid: u32) -> Result<Option<Process>, Unknown>;
    fn command(&self, pid: u32) -> Option<String>;
}

struct Native;

impl Kernel for Native {
    fn pids(&self) -> Option<Vec<u32>> {
        for _ in 0..3 {
            let expected = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
            // Leave room for processes that start between the two calls.
            let capacity = usize::try_from(expected).ok().filter(|count| *count > 0)? * 2;
            let mut pids = vec![0_i32; capacity];
            let bytes = i32::try_from(std::mem::size_of_val(pids.as_slice())).ok()?;
            let count = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
            let count = usize::try_from(count).ok().filter(|count| *count > 0)?;
            if count < capacity {
                pids.truncate(count);
                return Some(pids.into_iter().filter_map(|pid| u32::try_from(pid).ok()).collect());
            }
        }
        None
    }

    fn process(&self, pid: u32) -> Result<Option<Process>, Unknown> {
        let pid = i32::try_from(pid).ok().filter(|pid| *pid > 0).ok_or(Unknown)?;
        let mut info: ShortInfo = unsafe { std::mem::zeroed() };
        let size = std::mem::size_of_val(&info) as i32;
        let read = unsafe {
            libc::proc_pidinfo(
                pid,
                PROC_PIDT_SHORTBSDINFO,
                0,
                (&mut info as *mut ShortInfo).cast(),
                size,
            )
        };
        if read <= 0 {
            return if io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH) {
                Ok(None)
            } else {
                Err(Unknown)
            };
        }
        if read != size || info.pid != pid as u32 {
            return Err(Unknown);
        }
        let name = info.comm.split(|byte| *byte == 0).next().unwrap_or_default();
        Ok(Some(Process {
            uid: info.uid,
            name: String::from_utf8_lossy(name).into_owned(),
        }))
    }

    fn command(&self, pid: u32) -> Option<String> {
        let mut query = [libc::CTL_KERN, libc::KERN_PROCARGS2, i32::try_from(pid).ok()?];
        let mut data = vec![0_u8; ARGUMENTS_LIMIT];
        let mut size = data.len();
        let result = unsafe {
            libc::sysctl(
                query.as_mut_ptr(),
                query.len() as u32,
                data.as_mut_ptr().cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if result != 0 || size >= data.len() {
            return None;
        }
        joined_arguments(&data[..size])
    }
}

/// The arguments joined as ps prints them. The environment follows them in the
/// same block, so never read past the count.
fn joined_arguments(data: &[u8]) -> Option<String> {
    let count = usize::try_from(i32::from_ne_bytes(data.get(..4)?.try_into().ok()?)).ok()?;
    let rest = &data[4..];
    let rest = &rest[rest.iter().position(|byte| *byte == 0)?..];
    let mut rest = &rest[rest.iter().position(|byte| *byte != 0)?..];
    let mut arguments = Vec::new();
    for _ in 0..count {
        let end = rest.iter().position(|byte| *byte == 0)?;
        arguments.push(&rest[..end]);
        rest = &rest[end + 1..];
    }
    let command = String::from_utf8_lossy(&arguments.join(&b' ')).trim().to_string();
    (!command.is_empty()).then_some(command)
}

/// The kernel keeps the name of the file that was run, so moving or deleting it
/// later changes nothing. These are the only executables a daemon can start with.
fn may_be_tracker(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.contains("python") || name.contains("pypy") || name.starts_with("drifty-tracker")
}

fn inspect(kernel: &impl Kernel, pid: u32) -> Result<Inspected, Unknown> {
    for attempt in 0..TRANSIENT_RETRIES {
        if let Some(command) = kernel.command(pid) {
            return Ok(Inspected::Command(command));
        }
        let Some(process) = kernel.process(pid)? else {
            return Ok(Inspected::NotTracker);
        };
        if process.uid != unsafe { libc::geteuid() } {
            return if may_be_tracker(&process.name) {
                Err(Unknown)
            } else {
                Ok(Inspected::NotTracker)
            };
        }
        if attempt + 1 < TRANSIENT_RETRIES {
            thread::sleep(TRANSIENT_WAIT);
        }
    }
    Err(Unknown)
}

/// Every live command that can be a tracker daemon's. One possible daemon that
/// cannot be read makes the whole answer unknown.
fn table(kernel: &impl Kernel) -> Result<Vec<(u32, String)>, Unknown> {
    let pids = kernel.pids().ok_or(Unknown)?;
    // An incomplete list must not look like a missing daemon.
    if !pids.contains(&std::process::id()) {
        return Err(Unknown);
    }
    let mut commands = Vec::new();
    for pid in pids.into_iter().filter(|pid| *pid > 0) {
        let Some(process) = kernel.process(pid)? else {
            continue;
        };
        if !may_be_tracker(&process.name) {
            continue;
        }
        if let Inspected::Command(command) = inspect(kernel, pid)? {
            commands.push((pid, command));
        }
    }
    Ok(commands)
}

struct Reader(&'static AtomicUsize);
impl Drop for Reader {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Runs one kernel read without letting a stuck one hold the caller.
fn bounded<T: Send + 'static>(
    readers: &'static AtomicUsize,
    timeout: Duration,
    mut continue_read: impl FnMut() -> bool,
    read: impl FnOnce() -> Result<T, Unknown> + Send + 'static,
) -> Option<T> {
    if readers.fetch_add(1, Ordering::AcqRel) >= MAX_READERS {
        readers.fetch_sub(1, Ordering::AcqRel);
        return None;
    }
    let reader = Reader(readers);
    let (sender, receiver) = mpsc::channel();
    let deadline = Instant::now() + timeout;
    thread::Builder::new()
        .name("drifty-process-read".into())
        .spawn(move || {
            let _reader = reader;
            let _ = sender.send(read().ok());
        })
        .ok()?;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match receiver.recv_timeout(remaining.min(Duration::from_millis(10))) {
            Ok(answer) => return answer,
            Err(mpsc::RecvTimeoutError::Disconnected) => return None,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        if remaining.is_zero() || !continue_read() {
            return None;
        }
    }
}

/// What `pid` is running, or `None` if ps must decide.
pub(super) fn inspect_process(pid: u32) -> Option<Inspected> {
    bounded(&READERS, NATIVE_TIMEOUT, || true, move || inspect(&Native, pid))
}

/// Every possible tracker daemon, or `None` if ps must decide.
pub(super) fn tracker_processes(
    timeout: Duration,
    continue_read: impl FnMut() -> bool,
) -> Option<Vec<(u32, String)>> {
    bounded(&READERS, timeout.min(NATIVE_TIMEOUT), continue_read, || table(&Native))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::HashMap, process::Command};

    const OTHER_ACCOUNT: u32 = u32::MAX - 1;

    /// `None` for a process the kernel refuses to describe.
    #[derive(Default)]
    struct Fake {
        processes: HashMap<u32, Option<(u32, &'static str)>>,
        commands: HashMap<u32, &'static str>,
        incomplete: bool,
    }

    impl Fake {
        fn with(mut self, pid: u32, uid: u32, name: &'static str, command: Option<&'static str>) -> Self {
            self.processes.insert(pid, Some((uid, name)));
            if let Some(command) = command {
                self.commands.insert(pid, command);
            }
            self
        }
    }

    impl Kernel for Fake {
        fn pids(&self) -> Option<Vec<u32>> {
            let own = (!self.incomplete).then(std::process::id);
            // 999_999 exits between the list and the read.
            Some(self.processes.keys().copied().chain(own).chain([999_999]).collect())
        }
        fn process(&self, pid: u32) -> Result<Option<Process>, Unknown> {
            match self.processes.get(&pid) {
                None => Ok(None),
                Some(None) => Err(Unknown),
                Some(Some((uid, name))) => Ok(Some(Process { uid: *uid, name: name.to_string() })),
            }
        }
        fn command(&self, pid: u32) -> Option<String> {
            self.commands.get(&pid).map(|command| command.to_string())
        }
    }

    fn me() -> u32 {
        unsafe { libc::geteuid() }
    }

    #[test]
    fn only_a_process_that_is_gone_or_cannot_be_a_tracker_counts_as_stopped() {
        assert_eq!(inspect(&Fake::default(), 7).ok(), Some(Inspected::NotTracker));
        let reused = Fake::default().with(7, OTHER_ACCOUNT, "mdworker", None);
        assert_eq!(inspect(&reused, 7).ok(), Some(Inspected::NotTracker));
        // Everything else stays unknown, so no second tracker is started.
        for (uid, name) in [(me(), "drifty-tracker"), (me(), "anything"), (OTHER_ACCOUNT, "drifty-tracker")] {
            assert!(inspect(&Fake::default().with(7, uid, name, None), 7).is_err(), "{name}");
        }
        let mut refused = Fake::default();
        refused.processes.insert(7, None);
        assert!(inspect(&refused, 7).is_err());
    }

    #[test]
    fn one_unreadable_possible_tracker_makes_the_table_unknown() {
        let daemon = "/App/drifty-tracker daemon --db /task/t.sqlite3";
        let readable = || {
            Fake::default()
                .with(7, me(), "drifty-tracker", Some(daemon))
                .with(8, me(), "Finder", None)
                .with(9, OTHER_ACCOUNT, "launchd", None)
        };
        assert_eq!(table(&readable()).ok(), Some(vec![(7, daemon.to_string())]));
        assert!(table(&readable().with(10, me(), "drifty-tracker", None)).is_err());
        assert!(table(&readable().with(10, OTHER_ACCOUNT, "Python", None)).is_err());
        let mut incomplete = readable();
        incomplete.incomplete = true;
        assert!(table(&incomplete).is_err());
    }

    #[test]
    fn arguments_never_include_the_environment_or_a_cut_block() {
        let block = |count: i32, tail: &[u8]| [&count.to_ne_bytes()[..], b"/bin/x\0\0\0", tail].concat();
        assert_eq!(
            joined_arguments(&block(3, b"/bin/x\0--db\0/a b\0SECRET=1\0")).as_deref(),
            Some("/bin/x --db /a b")
        );
        for broken in [block(2, b"/bin/x\0cut"), block(0, b"/bin/x\0"), block(-1, b"/bin/x\0"), vec![1, 0, 0]] {
            assert_eq!(joined_arguments(&broken), None);
        }
    }

    #[test]
    fn a_stuck_read_neither_holds_the_caller_nor_piles_up() {
        static STUCK: AtomicUsize = AtomicUsize::new(0);
        let (release, held) = mpsc::channel::<()>();
        let held = std::sync::Arc::new(std::sync::Mutex::new(held));
        let started = Instant::now();
        for _ in 0..MAX_READERS + 3 {
            let held = held.clone();
            assert!(bounded(&STUCK, Duration::from_millis(30), || true, move || {
                let _ = held.lock().unwrap().recv();
                Ok(())
            })
            .is_none());
            assert!(STUCK.load(Ordering::SeqCst) <= MAX_READERS);
        }
        assert!(started.elapsed() < Duration::from_secs(1));
        drop(release);
        while STUCK.load(Ordering::SeqCst) > 0 {
            assert!(started.elapsed() < Duration::from_secs(5));
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(bounded(&STUCK, Duration::from_secs(5), || true, || Ok(1)), Some(1));
        let started = Instant::now();
        assert!(bounded(&STUCK, Duration::from_secs(5), || false, || {
            thread::sleep(Duration::from_millis(300));
            Ok(())
        })
        .is_none());
        assert!(started.elapsed() < Duration::from_millis(250));
    }

    #[test]
    fn the_short_record_matches_the_system_header() {
        let dir = tempfile::tempdir().unwrap();
        let (source, program) = (dir.path().join("abi.c"), dir.path().join("abi"));
        std::fs::write(&source, "#include <stddef.h>\n#include <stdio.h>\n#include <sys/proc_info.h>\nint main(void){typedef struct proc_bsdshortinfo T;printf(\"%d %zu %zu %zu\",PROC_PIDT_SHORTBSDINFO,sizeof(T),offsetof(T,pbsi_comm),offsetof(T,pbsi_uid));}\n").unwrap();
        assert!(Command::new("/usr/bin/clang").arg(&source).arg("-o").arg(&program).status().unwrap().success());
        let output = Command::new(&program).output().unwrap();
        assert_eq!(
            String::from_utf8(output.stdout).unwrap(),
            format!(
                "{} {} {} {}",
                PROC_PIDT_SHORTBSDINFO,
                std::mem::size_of::<ShortInfo>(),
                std::mem::offset_of!(ShortInfo, comm),
                std::mem::offset_of!(ShortInfo, uid)
            )
        );
    }

    #[test]
    fn a_real_process_matches_ps_and_is_gone_after_exit_even_before_it_is_reaped() {
        let mut child = Command::new("/bin/sleep").args(["30"]).env("PRIVATE", "x").spawn().unwrap();
        let pid = child.id();
        let ps = Command::new("/bin/ps").args(["-p", &pid.to_string(), "-o", "command="]).output().unwrap();
        let ps = String::from_utf8(ps.stdout).unwrap().trim().to_string();
        let seen = inspect(&Native, pid).ok();
        let listed = Native.pids().unwrap().contains(&pid);
        child.kill().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while inspect(&Native, pid).ok() != Some(Inspected::NotTracker) && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(5));
        }
        let zombie = inspect(&Native, pid).ok();
        child.wait().unwrap();
        assert_eq!(seen, Some(Inspected::Command(ps)));
        assert!(listed);
        assert_eq!(zombie, Some(Inspected::NotTracker));
        assert_eq!(inspect(&Native, pid).ok(), Some(Inspected::NotTracker));
        // launchd belongs to root and cannot be a tracker.
        assert_eq!(inspect(&Native, 1).ok(), Some(Inspected::NotTracker));
    }

    /// A record the kernel refuses would send every check back to ps unnoticed.
    #[test]
    fn every_listed_process_can_be_described_without_ps() {
        let pids = Native.pids().unwrap();
        assert!(pids.contains(&std::process::id()) && pids.contains(&1));
        let refused: Vec<_> = pids
            .iter()
            .filter(|pid| **pid > 0 && Native.process(**pid).is_err())
            .collect();
        assert!(refused.is_empty(), "refused: {refused:?} of {}", pids.len());
        let own = Native.process(std::process::id()).ok().flatten().unwrap();
        assert_eq!(own.uid, me());
        assert_eq!(Native.process(1).ok().flatten().unwrap().name, "launchd");
    }
}
