#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { applyEdits, modify } from "jsonc-parser";
import { parse } from "semver";
import pkg from "../package.json" with { type: "json" };

const printBanner = () => {
	console.error(`publish-snapshot v${pkg.version}\n`);
};

const verifyGitRepo = () => {
	const status = execFileSync("git", ["status", "--porcelain"], {
		encoding: "utf-8",
	}).trimEnd();
	if (status.length > 0) {
		throw new Error(
			`Git repository has uncommitted changes. Please commit or stash them before running this script.\n${status}`,
		);
	}
};

const getShortCommitHash = () => {
	const commitHash = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
		encoding: "utf-8",
	}).trim();
	if (commitHash.length === 0) {
		throw new Error("Failed to retrieve the current Git commit hash.");
	}
	return commitHash;
};

/**
 * @returns {Promise<{src: string, version: string}>}
 */
const readPackageJson = async () => {
	const src = await readFile("./package.json", { encoding: "utf-8" });
	const parsed = /** @type {{version?: string}} */ (JSON.parse(src));
	const { version } = parsed;
	if (!version) throw new Error("Version field not found in package.json");
	return { src, version };
};

/**
 * @param {string} version
 * @param {string} commitHash
 */
const createSnapshotVersion = (version, commitHash) => {
	const parsed = parse(version);
	if (!parsed) throw new Error(`Invalid version format: ${version}`);
	if (parsed.prerelease.length > 0)
		throw new Error(`Version must not be a pre-release: ${version}`);
	const snapshotVersion = parse(`${version}-snapshot-${commitHash}`);
	if (!snapshotVersion)
		throw new Error(
			`Failed to create snapshot version from: ${version}, commit: ${commitHash}`,
		);
	return snapshotVersion.format();
};

/**
 * @param {string} src
 * @param {string} snapshotVersion
 */
const updatePackageJson = async (src, snapshotVersion) => {
	const edits = modify(src, ["version"], snapshotVersion, {});
	const updated = applyEdits(src, edits);
	await writeFile("./package.json", updated, { encoding: "utf-8" });
};

/**
 * @param {string} src
 */
const revertPackageJson = async (src) => {
	await writeFile("./package.json", src, { encoding: "utf-8" });
};

/**
 * @param {string[]} args
 */
const npmPublish = (args) => {
	execFileSync("npm", ["publish", ...args], { stdio: "inherit" });
};

const main = async () => {
	try {
		printBanner();
		verifyGitRepo();
		const extraArgs = process.argv.slice(2);
		const commitHash = getShortCommitHash();
		const { src, version } = await readPackageJson();
		const snapshotVersion = createSnapshotVersion(version, commitHash);
		try {
			await updatePackageJson(src, snapshotVersion);
			npmPublish(extraArgs);
		} finally {
			await revertPackageJson(src);
		}
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error("Error:", message);
		process.exit(1);
	}
};

await main();
