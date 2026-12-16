// 포장 직후: 윈도우 exe에 아이콘·버전 정보 넣기, 맥 앱에 애드혹 서명
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(ctx) {
  const { electronPlatformName, appOutDir, packager } = ctx;
  const version = packager.appInfo.version;
  if (electronPlatformName === 'win32') {
    const ResEdit = require('resedit/cjs');
    const { load } = ResEdit;
    const R = await load();
    const exePath = path.join(appOutDir, packager.appInfo.productFilename + '.exe');
    const exeAlt = path.join(appOutDir, 'LuluEditor.exe');
    const target = fs.existsSync(exeAlt) ? exeAlt : exePath;
    const exe = R.NtExecutable.from(fs.readFileSync(target), { ignoreCert: true });
    const res = R.NtExecutableResource.from(exe);
    const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
    R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));
    const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
    const [a, b, c] = version.split('.').map(Number);
    vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: '루루에디터', FileDescription: '루루에디터 — 한국어 문서용 텍스트 편집기', CompanyName: '아리드리', LegalCopyright: '© 2026 김장길', OriginalFilename: 'LuluEditor.exe', InternalName: 'LuluEditor' });
    vi.outputToResourceEntries(res.entries);
    res.outputResource(exe);
    fs.writeFileSync(target, Buffer.from(exe.generate()));
    console.log('  • exe 아이콘·버전 정보 설정:', path.basename(target));
  }
  if (electronPlatformName === 'darwin') {
    const app = fs.readdirSync(appOutDir).find(f => f.endsWith('.app'));
    const appPath = path.join(appOutDir, app);
    // 서명 도구: 환경 변수 LULU_SIGNTOOL → build/rcodesign → (맥에서 빌드할 때) codesign
    const rc = process.env.LULU_SIGNTOOL || path.join(__dirname, 'rcodesign');
    if (fs.existsSync(rc)) execFileSync(rc, ['sign', appPath], { stdio: 'inherit' });
    else if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    else throw new Error('맥 앱 서명 도구(rcodesign)가 없습니다 — scripts/build-all.sh로 빌드하거나 desktop/build/rcodesign을 두세요');
    console.log('  • 애드혹 서명 완료:', app);
  }
};
