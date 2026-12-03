const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { zip } = require("compressing");

const root = path.resolve(__dirname, "..");
const details = require("../package.json");
const updateFiles = ["update.json", "update-beta.json"];

function createBuildFixture(t, version) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "attanger-build-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.cpSync(path.join(root, "addon"), path.join(directory, "addon"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(directory, "src"));
  fs.writeFileSync(
    path.join(directory, "src/index.ts"),
    "globalThis.ATTANGER_BUILD_MODE = __env__;\n",
  );
  fs.cpSync(path.join(root, "scripts"), path.join(directory, "scripts"), {
    recursive: true,
  });
  fs.symlinkSync(
    path.join(root, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );
  fs.writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify({ ...details, version }),
  );
  for (const filename of updateFiles) {
    fs.writeFileSync(path.join(directory, filename), `preserve ${filename}\n`);
  }
  return directory;
}

function runBuild(directory, ...args) {
  execFileSync(process.execPath, ["scripts/build.mjs", "production", ...args], {
    cwd: directory,
    stdio: "pipe",
  });
}

test("local build command retains type checking and production packaging", () => {
  assert.equal(
    details.scripts["build:local"],
    "tsc --noEmit && node scripts/build.mjs production --local",
  );
  assert.equal(
    details.scripts.build,
    "tsc --noEmit && node scripts/build.mjs production",
  );
});

for (const version of ["1.0.0", "1.0.1-beta.1"]) {
  const isBeta = version.includes("-");
  const channel = isBeta ? "update-beta.json" : "update.json";

  test(`local production packaging preserves public manifests and creates a valid ${version} XPI`, async (t) => {
    const directory = createBuildFixture(t, version);
    runBuild(directory, "--local");

    for (const filename of updateFiles) {
      assert.equal(
        fs.readFileSync(path.join(directory, filename), "utf8"),
        `preserve ${filename}\n`,
      );
    }

    const archive = path.join(directory, "build", `${details.name}.xpi`);
    assert.ok(fs.statSync(archive).size > 0);
    const extracted = path.join(directory, "extracted");
    await zip.uncompress(archive, extracted);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(extracted, "manifest.json"), "utf8"),
    );
    assert.equal(manifest.version, version);
    assert.equal(manifest.applications.zotero.id, details.config.addonID);
    assert.equal(
      manifest.applications.zotero.update_url,
      new URL(channel, details.config.updateJSON).href,
    );
    const bundle = fs.readFileSync(
      path.join(
        extracted,
        "chrome/content/scripts",
        `${details.config.addonRef}.js`,
      ),
      "utf8",
    );
    assert.match(bundle, /ATTANGER_BUILD_MODE = "production"/);
    assert.doesNotMatch(bundle, /__env__/);
  });

  test(`normal production build prepares update manifests for ${version}`, (t) => {
    const directory = createBuildFixture(t, version);
    runBuild(directory);

    for (const filename of updateFiles) {
      const source = fs.readFileSync(path.join(directory, filename), "utf8");
      if (isBeta && filename === "update.json") {
        assert.equal(source, "preserve update.json\n");
        continue;
      }
      const manifest = JSON.parse(source);
      const [update] = manifest.addons[details.config.addonID].updates;
      assert.equal(update.version, version);
      const download = isBeta ? `download/v${version}` : "latest/download";
      assert.equal(
        update.update_link,
        `${details.config.releasePage}/${download}/${details.name}.xpi`,
      );
    }
  });
}
