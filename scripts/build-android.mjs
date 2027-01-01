import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const isWindows = process.platform === 'win32';
const npm = isWindows ? 'npm.cmd' : 'npm';
const npx = isWindows ? 'npx.cmd' : 'npx';
function run(command, args, cwd = process.cwd()) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: isWindows });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(npm, ['run', 'build']);
if (!existsSync(join(process.cwd(), 'android'))) run(npx, ['cap', 'add', 'android']);
run(npx, ['cap', 'sync', 'android']);
const wrapper = join(process.cwd(), 'android', isWindows ? 'gradlew.bat' : 'gradlew');
run(wrapper, ['assembleDebug'], join(process.cwd(), 'android'));
console.log('\nAPK output: android/app/build/outputs/apk/debug/app-debug.apk');
