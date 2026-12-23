# Prepare a pinned, unmodified Windows runtime. No install, no PATH changes.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$folder=Join-Path $root '.local/runtime'
[void](New-Item -Path $folder -ItemType Directory -Force)
$v='v24.24.0'
$file="node-$v-win-x64.zip"
$target=Join-Path $folder $file
$digest='97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$exe='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
if (-not (Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target).Hash -ne $digest) {
  curl.exe --fail --retry 3 --silent --show-error --max-time 180 -o $target "https://nodejs.org/dist/$v/$file"
  if ($LASTEXITCODE) {throw "Runtime download failed"}
}
if ((Get-FileHash -LiteralPath $target).Hash -ne $digest) {throw 'Runtime checksum mismatch'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($target)
try {
  foreach ($name in 'node.exe','LICENSE','README.md') {
    $entry=$z.GetEntry("node-$v-win-x64/$name")
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $folder $name),$true)
  }
} finally {$z.Dispose()}
$bin=Join-Path $folder node.exe
if ((Get-FileHash -LiteralPath $bin).Hash -ne $exe) {throw 'Binary checksum mismatch'}
$auth=Get-AuthenticodeSignature -LiteralPath $bin
if ($auth.Status -ne 'Valid' -or $auth.SignerCertificate.Subject -notmatch 'OpenJS Foundation') {throw "Invalid Authenticode signature $($auth.Status)"}
Write-Output "$($auth.SignerCertificate.Subject) $($auth.Status)"
& $bin -v
