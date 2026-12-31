## How to Prepare a Release for the JS SDK
Before running this script, the user must make sure that they have the write permissions to the JS SDK repository.

The packages (`@1password/sdk-core` and `@1password/sdk`) are published to npm only through GitHub Actions with npm trusted publishing ([below](#publish-with-npm-trusted-publishing)). The "Publish to npm (trusted publishing)" workflow publishes over OIDC, so no npm token is involved.

Step 1. Make any changes to the SDK as required on a feature branch or main branch.
NOTE: If ran on a main branch, a release branch will be created.

Step 2. Go to the root of the repo if the SDK core has been updated then run
```
npm run prep-release
```
but if it hasn't changed then run 
```
npm run prep-release-no-core
```
Follow the scripts instructions and the release has now been prepped.

Step 3. Ensure that the correct files have been updated - i.e. version/build files, release-notes have been updated. Suggest doing a `git diff` to see the changes.
The prep script updates:
- `client/src/version.ts` (version, build number, and core version)
- `client/release/RELEASE-NOTES`
- the `version` in `client/package.json`, and in `wasm/package.json` if the SDK core has been updated
- the `@1password/sdk-core` dependency in `client/package.json` and the `@1password/sdk` dependency in `examples/package.json`

### Publish with npm trusted publishing

The [`publish-npm.yml`](../../.github/workflows/publish-npm.yml) workflow publishes the packages from GitHub Actions. It authenticates to npm with the job's OIDC token, so no `NPM_TOKEN` is needed, and npm adds a provenance attestation to each published version.

After a real publish, the workflow also creates the `v<version>` tag and the GitHub release. It doesn't bump versions or commit; those come from the release PR in Steps 1-3.

Step 4. Merge the release PR from Steps 1-3. Merge into `main` for a stable release, or into the beta release branch for a beta release. The beta release branch must be `beta` or named `release/...` (for example `release/0.5.0-beta`), because the environment only allows `main`, `beta`, and `release/*`.

Run the workflow after merging, not from the release PR's own branch (`rc/...` or `sdk-core/...`). Those branches aren't reviewed yet. `sdk-core/...` branches are also pushed automatically by the SDK core publish workflow. The environment doesn't allow either. The workflow publishes the versions that are in the `package.json` files on the branch it runs from, and fails if they don't match `client/src/version.ts`.

Step 5. In GitHub, go to **Actions** → **Publish to npm (trusted publishing)** → **Run workflow**, select the branch from Step 4, and set the inputs:

| Input | Value |
|---|---|
| Release channel | `beta` or `stable` |
| Also publish @1password/sdk-core | Checked if the SDK core has been updated (you ran `npm run prep-release` rather than `npm run prep-release-no-core`) |
| Dry run | Leave checked for the first run. It runs `npm publish --dry-run`, so nothing is published. |

Check the dry run's output, then run the workflow again with **Dry run** unchecked to publish.

For stable releases, the workflow also points the `latest` dist-tag at the new versions.

Step 6. Check the GitHub release. After the publish, the workflow's "GitHub release" job creates the tag `v<version>` on the commit it published, then creates the release "Release <version>" from `client/release/RELEASE-NOTES`. Beta versions are marked as pre-releases.

The tag is a lightweight tag created by `github-actions[bot]`, so it isn't signed itself. It points at the release PR's merge commit, which GitHub signs when the PR is merged in the web UI, so the release shows as Verified.

### Re-running after a failure

- The workflow skips any package version that's already on npm, so it's safe to re-run. For example, if it published `@1password/sdk-core` but failed before `@1password/sdk`, run it again with the same inputs.
- If tag `v<version>` already exists on a different commit than the one the workflow published, the release job fails rather than reuse it.

### Maintaining the trusted publishing setup

- Both npm packages (`@1password/sdk-core` and `@1password/sdk`) have a trusted publisher on npmjs.com for the `1Password/onepassword-sdk-js` repository, the `publish-npm.yml` workflow, and the `onepassword-sdk-js` GitHub environment. Renaming the workflow file or the environment breaks publishing until the trusted publishers are updated to match.
- The `onepassword-sdk-js` environment's protection rules are what stop an unreviewed branch from publishing. npm's trusted publisher doesn't check the branch, and anyone with write access can run the workflow from any branch. That run uses the branch's own copy of the workflow file, so a branch check inside the workflow wouldn't help. The environment needs these rules (Settings → Environments, repo admin only):
  - **Deployment branches and tags:** "Selected branches and tags", limited to `main`, `beta`, and `release/*`. These are the branches releases are merged into. Don't add `rc/*` or `sdk-core/*`: those are the unreviewed release PR branches, and `sdk-core/*` is pushed automatically.
  - **Required reviewers:** the `1Password/open-source` team, with "Prevent self-review" on, so a second person approves each publish.

  Set these up before adding the trusted publishers on npmjs.com, and keep them in place. Every run, including a dry run, then waits for a reviewer's approval.
- The environment protects the npm publish, not the tag and release. A branch's edited copy of the workflow could skip the release job's checks and create them. That's no more than anyone with write access can already do by hand.
- Stable releases need "Allow npm dist-tag" enabled on both trusted publishers, so the workflow can point `latest` at the new version. "npm publish" must be enabled too. "npm stage publish" is always on.
- A new trusted publisher shows "Pending validation" until its first real publish, and it expires if nothing is published within 2 days. A dry run doesn't count. If it expires, delete it and create it again.
- The `repository` field in `client/package.json` and `wasm/package.json` must keep pointing at this repository. npm checks it against the workflow's repository when it attaches provenance.
- Set both packages' publishing access on npmjs.com to "Require two-factor authentication and disallow tokens", so npm rejects any publish that doesn't come through the trusted publisher. Don't add an npm token or an `.npmrc` with `_authToken` back to this repo.
