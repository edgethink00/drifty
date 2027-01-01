import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { checkRoot, configuredRoot } from "./rust-test-scratch.mjs";

const scripts = dirname(fileURLToPath(import.meta.url));
const GIB = 1024 ** 3;
const roomy = () => ({ bavail: 100, bsize: GIB });

// The real runner in a throwaway checkout, with a cargo that records its target.
function checkout(t, cargo) {
  const dir = mkdtempSync(join(tmpdir(), "rust-runner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["scripts", "bin", "root", "home", "src-tauri/binaries"]) mkdirSync(join(dir, name), { recursive: true });
  for (const name of ["run-rust-tests.mjs", "rust-test-scratch.mjs"]) copyFileSync(join(scripts, name), join(dir, "scripts", name));
  writeFileSync(join(dir, "bin/cargo"), `#!/bin/sh\necho "$CARGO_TARGET_DIR" > "$OUT"\nif [ -n "$CARGO_TARGET_DIR" ]; then mkdir -p "$CARGO_TARGET_DIR"; echo built > "$CARGO_TARGET_DIR/object"; fi\n${cargo}\n`);
  chmodSync(join(dir, "bin/cargo"), 0o755);
  const env = { ...process.env, HOME: join(dir, "home"), PATH: `${join(dir, "bin")}:/usr/bin:/bin`, OUT: join(dir, "out"), DRIFTY_RUST_TEST_ROOT: join(dir, "root") };
  delete env.CARGO_TARGET_DIR;
  return {
    dir, env,
    args: [join(dir, "scripts/run-rust-tests.mjs")],
    target: () => (existsSync(env.OUT) ? readFileSync(env.OUT, "utf8").trim() : null),
    left: () => readdirSync(join(dir, "root")),
  };
}

const mac = { skip: process.platform !== "darwin" };

test("keeps cargo's own folder unless the computer sets one aside", mac, (t) => {
  const c = checkout(t, "exit 0");
  delete c.env.DRIFTY_RUST_TEST_ROOT;
  assert.equal(spawnSync(process.execPath, c.args, { env: c.env }).status, 0);
  assert.equal(c.target(), "");
  assert.equal(configuredRoot({ CARGO_TARGET_DIR: "/kept", DRIFTY_RUST_TEST_ROOT: "/disk" }), null);
  mkdirSync(join(c.env.HOME, ".config/drifty"), { recursive: true });
  writeFileSync(join(c.env.HOME, ".config/drifty/rust-test-root"), "/disk\n");
  assert.equal(configuredRoot({}, c.env.HOME), "/disk");
});

test("removes the build after a pass and after a failure, keeping the exit code", mac, (t) => {
  for (const code of [0, 101]) {
    const c = checkout(t, `exit ${code}`);
    const run = spawnSync(process.execPath, c.args, { env: c.env, encoding: "utf8" });
    // The machine running this test may itself be short of space.
    if (run.status === 75) return t.skip(run.stderr);
    assert.equal(run.status, code);
    assert.match(c.target(), /^\/Volumes\/drifty-rust-test-\w+\/target$/);
    assert.deepEqual(c.left(), []);
  }
});

test("removes the build when stopped, and the next run clears one that was killed", mac, async (t) => {
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    const c = checkout(t, "sleep 30");
    const child = spawn(process.execPath, c.args, { env: c.env, stdio: "ignore" });
    const closed = new Promise((done) => child.on("close", done));
    for (let i = 0; i < 1200 && !c.target() && child.exitCode === null; i++) await wait(50);
    if (child.exitCode === 75) return t.skip("short of space");
    const { cargo } = JSON.parse(readFileSync(join(c.dir, "root", c.left()[0], "owner.json"), "utf8"));
    child.kill(signal);
    const status = await closed;
    if (signal === "SIGTERM") {
      assert.equal(status, 143);
    } else {
      // Cargo outlives a killed runner, so its folder is still in use.
      writeFileSync(join(c.dir, "bin/cargo"), "#!/bin/sh\nexit 0\n");
      spawnSync(process.execPath, c.args, { env: c.env });
      assert.equal(c.left().length, 1);
      process.kill(-cargo, "SIGKILL");
      await wait(200);
      spawnSync(process.execPath, c.args, { env: c.env });
    }
    assert.deepEqual(c.left(), []);
  }
});

test("does not start, or create the folder, when the disk is missing", mac, (t) => {
  const c = checkout(t, "exit 0");
  c.env.DRIFTY_RUST_TEST_ROOT = join(c.dir, "missing");
  const run = spawnSync(process.execPath, c.args, { env: c.env, encoding: "utf8" });
  assert.equal(run.status, 75);
  assert.match(run.stderr, /is its disk attached/);
  assert.equal(c.target(), null);
  assert.equal(existsSync(c.env.DRIFTY_RUST_TEST_ROOT), false);
});

test("refuses a leftover /Volumes folder and a disk short of space", mac, () => {
  const volumes = (mounted) => ({
    temp: "/tmp", statfs: roomy, realpath: (path) => path,
    stat: (path) => ({ isDirectory: () => true, dev: mounted && path !== "/Volumes" ? 2 : 1 }),
  });
  assert.throws(() => checkRoot("/Volumes/Disk/tests", volumes(false)), /not a mounted disk/);
  assert.equal(checkRoot("/Volumes/Disk/tests", volumes(true)), "/Volumes/Disk/tests");
  const short = (low) => ({ ...volumes(true), statfs: (path) => ({ bavail: path === low ? 1 : 100, bsize: GIB }) });
  assert.throws(() => checkRoot("/Volumes/Disk/tests", short("/Volumes/Disk/tests")), /1\.0 GiB free; 20 GiB/);
  assert.throws(() => checkRoot("/Volumes/Disk/tests", short("/tmp")), /1\.0 GiB free; 2 GiB/);
});
