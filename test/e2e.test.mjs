import { strict as assert } from "node:assert";
import { execSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { after, before, test } from "node:test";

/** @type { import("node:child_process").ChildProcessWithoutNullStreams } */
let server;
/** @type {string} */
let dir;
/** @type {string} */
let srcDir;
/** @type {string} */
let installDir;

const rootDir = join(import.meta.dirname, "..");
const pkgName = "e2e-publish-snapshot-test";
const registry = "http://127.0.0.1:4873/";

before(async () => {
	const config = join(import.meta.dirname, "config.yaml");
	server = spawn("verdaccio", [`-c=${config}`, `-l=${registry}`]);
	dir = await mkdtemp(`${tmpdir()}${sep}publish-snapshot-e2e-`);
	srcDir = join(dir, pkgName);
	installDir = join(dir, "install");
	await mkdir(srcDir);
	await mkdir(installDir);
});

after(async () => {
	server.kill();
	await rm(dir, { recursive: true });
});

test("e2e", { concurrency: false }, async () => {
	const tgzFile = execSync("npm pack", {
		stdio: ["ignore", "pipe", "ignore"],
		encoding: "utf-8",
		cwd: rootDir,
	}).trim();

	execSync("npm init -y", { cwd: srcDir });
	execSync(`npm install -D ${join(rootDir, tgzFile)}`, { cwd: srcDir });
	const files = await readdir(join(srcDir, "node_modules"));
	assert.deepEqual(files, [".bin", ".package-lock.json", "publish-snapshot"]);

	execSync("git init --initial-branch main", { cwd: srcDir });
	execSync("git config user.email 'you@example.com'", { cwd: srcDir });
	execSync("git config user.name 'Your Name'", { cwd: srcDir });
	execSync("git add .", { cwd: srcDir });
	execSync("git commit -m wip", { cwd: srcDir });
	const stdout = execSync(
		`npx publish-snapshot --tag latest --registry ${registry}`,
		{
			cwd: srcDir,
			encoding: "utf-8",
			env: {
				...process.env,
				NPM_CONFIG_USERCONFIG: join(import.meta.dirname, ".npmrc"),
			},
		},
	);
	const version = stdout.trim().split("@")[1];
	assert(typeof version === "string", "version is defined");
	assert.match(version, /[^-]+-snapshot-[0-9a-f]{7}/, "version is snapshot");
	const snapshotVersion = version;

	execSync(`npm install ${pkgName}@latest --registry ${registry}`, {
		stdio: "pipe",
		cwd: installDir,
	});
	const pkg = JSON.parse(
		await readFile(join(installDir, "node_modules", pkgName, "package.json"), {
			encoding: "utf-8",
		}),
	);
	assert.equal(pkg.version, snapshotVersion);
});
