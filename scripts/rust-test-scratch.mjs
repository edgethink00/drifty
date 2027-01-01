import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";

const GIB = 1024 ** 3;
const PREFIX = "drifty-rust-test-";
const OWNER = "owner.json";
const IMAGE = "build.sparsebundle";
// A full debug test build takes several GiB; the rest keeps the disk usable.
const OUTPUT_FREE_GIB = 20;
const TEMP_FREE_GIB = 2;

/** The disk this computer sets aside for test builds, or null for cargo's default. */
export function configuredRoot(env = process.env, home = homedir()) {
  // An explicit target folder is the caller's choice, for example to reuse a build.
  if (env.CARGO_TARGET_DIR) return null;
  if (env.DRIFTY_RUST_TEST_ROOT) return env.DRIFTY_RUST_TEST_ROOT;
  try {
    return readFileSync(join(home, ".config/drifty/rust-test-root"), "utf8").trim() || null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** Throws unless the disk is attached and both volumes have room. Never creates the root. */
export function checkRoot(root, { temp = tmpdir(), stat = statSync, statfs = statfsSync, realpath = realpathSync } = {}) {
  if (!isAbsolute(root)) throw new Error(`${root} is not an absolute path`);
  let path;
  try {
    path = realpath(root);
    if (!stat(path).isDirectory()) throw new Error("not a folder");
  } catch (error) {
    throw new Error(`${root} is not available (${error.code ?? error.message}); is its disk attached?`);
  }
  // A folder left behind under /Volumes belongs to the startup disk.
  const volume = path.match(/^\/Volumes\/[^/]+/)?.[0];
  if (volume && stat(volume).dev === stat("/Volumes").dev) throw new Error(`${volume} is not a mounted disk`);
  for (const [place, need] of [[path, OUTPUT_FREE_GIB], [temp, TEMP_FREE_GIB]]) {
    const { bavail, bsize } = statfs(place);
    const free = (bavail * bsize) / GIB;
    if (free < need) throw new Error(`${place} has ${free.toFixed(1)} GiB free; ${need} GiB is needed`);
  }
  return path;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

function command(path, ...args) {
  const run = spawnSync(path, args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${basename(path)} ${args[0]} failed: ${(run.stderr || run.stdout || run.error?.message || "").trim()}`);
}
const hdiutil = (...args) => command("/usr/bin/hdiutil", ...args);

const mountOf = (folder) => join("/Volumes", basename(folder));
const mounted = (folder) => existsSync(mountOf(folder)) && statSync(mountOf(folder)).dev !== statSync("/Volumes").dev;

/**
 * Builds go into a throwaway APFS image: an external disk is often ExFAT, where
 * the many small files of a build are far slower, and the whole build then goes
 * away with one folder. Not ASIF, although it is faster: its driver
 * (AppleDiskImages2) crashed a Mac running macOS 27.0 while it served an ASIF
 * image on an ExFAT disk. Sparse bundles use the older driver, and are much
 * faster there than single-file sparse images. The image mounts under /Volumes,
 * which only root can write to, so losing the disk cannot send the build to the
 * startup disk.
 */
function attachImage(folder) {
  const image = join(folder, IMAGE);
  hdiutil("create", "-quiet", "-type", "SPARSEBUNDLE", "-size", "60g", "-fs", "APFS", "-volname", basename(folder), image);
  hdiutil("attach", "-quiet", "-nobrowse", "-owners", "on", image);
  if (!mounted(folder)) throw new Error(`${image} did not mount`);
  return join(mountOf(folder), "target");
}

function removeFolder(folder) {
  // Never delete an image that would not detach.
  if (mounted(folder)) command("/usr/sbin/diskutil", "eject", mountOf(folder));
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Removes folders whose runner and cargo processes are both gone, such as after SIGKILL. */
export function removeAbandoned(root) {
  for (const name of readdirSync(root)) {
    if (!name.startsWith(PREFIX)) continue;
    const folder = join(root, name);
    try {
      if (!lstatSync(folder).isDirectory()) continue;
      const { runner, cargo } = JSON.parse(readFileSync(join(folder, OWNER), "utf8"));
      if (!Number.isInteger(runner) || alive(runner) || (cargo && alive(-cargo))) continue;
      removeFolder(folder);
    } catch (error) {
      console.error(`[rust tests] left ${folder}: ${error.message}`);
    }
  }
}

/** Runs cargo with a target folder that exists only for this run. */
export async function runInScratch(root, args, options) {
  const path = checkRoot(root);
  removeAbandoned(path);
  const folder = mkdtempSync(join(path, PREFIX));
  const own = (cargo) => writeFileSync(join(folder, OWNER), JSON.stringify({ runner: process.pid, cargo }));
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  let child;
  let stopped;
  const stop = (signal) => {
    // A second signal, or a group that ignores the first, must not keep the folder.
    const kill = (name) => { try { process.kill(-child.pid, name); } catch { /* already gone */ } };
    if (child?.pid) kill(stopped ? "SIGKILL" : signal);
    if (!stopped && child?.pid) setTimeout(kill, 5000, "SIGKILL").unref();
    stopped ??= signal;
  };
  for (const signal of signals) process.on(signal, stop);
  try {
    own();
    const target = attachImage(folder);
    // Let a signal that arrived while the image was being made end the run here.
    await new Promise((next) => setImmediate(next));
    if (stopped) return { status: null, signal: stopped };
    console.error(`[rust tests] building in ${folder}, removed afterwards. Set CARGO_TARGET_DIR to keep a build.`);
    return await new Promise((done) => {
      child = spawn("cargo", args, {
        ...options,
        env: { ...options.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0" },
        detached: true,
      });
      if (child.pid) own(child.pid);
      child.on("error", (error) => done({ error }));
      child.on("close", (status, signal) => done({ status, signal: signal ?? stopped }));
    });
  } finally {
    // Tests can leave processes that still write to the folder.
    if (child?.pid) try { process.kill(-child.pid, "SIGKILL"); } catch { /* none left */ }
    for (const signal of signals) process.off(signal, stop);
    try {
      removeFolder(folder);
    } catch (error) {
      console.error(`[rust tests] could not remove ${folder}: ${error.message}`);
    }
  }
}
