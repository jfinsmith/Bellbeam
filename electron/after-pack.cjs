// Ad-hoc sign the packaged app. Without any signature, Apple Silicon Macs refuse to launch it at all.
// This is not a Developer ID signature: Gatekeeper still asks the user to approve the first launch.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
exports.default = async ctx => {
  if (ctx.electronPlatformName !== 'darwin') return;
  const appPath = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
};
