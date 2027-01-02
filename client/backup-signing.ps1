#Requires -Version 7.4
using namespace System.Security.Cryptography
using namespace System.IO
param([string]$SigningDir = 'D:\dev\Echo1017', [string]$BackupPath)
. "$PSScriptRoot\signing-common.ps1"

$dir = Resolve-SigningPath $SigningDir
if (!$BackupPath) { $BackupPath = Join-Path $dir $backupName }
$file = Resolve-SigningPath $BackupPath
if ([File]::Exists($file)) { throw '备份已存在。请使用 -BackupPath 指定新文件名。' }
$store = [File]::ReadAllBytes("$dir\echo.p12")
$der = [File]::ReadAllBytes("$dir\echo.cer")
$pass = Get-Content -LiteralPath "$dir\password.dpapi" | ConvertTo-SecureString
try {
    $fingerprint = Test-SigningPair $store $der $pass
    $salt = [RandomNumberGenerator]::GetBytes(16)
    $nonce = [RandomNumberGenerator]::GetBytes(12)
    $key = New-BackupKey $salt -ConfirmPassword
    $plain = [Text.Encoding]::UTF8.GetBytes((@{
        store = [Convert]::ToBase64String($store)
        cert = [Convert]::ToBase64String($der)
        password = [Net.NetworkCredential]::new('', $pass).Password
    } | ConvertTo-Json -Compress))
    $cipher = [byte[]]::new($plain.Length)
    $tag = [byte[]]::new(16)
    $aes = [AesGcm]::new($key, 16)
    $aes.Encrypt($nonce, $plain, $cipher, $tag, $magic)
    $stream = [File]::Open($file, [FileMode]::CreateNew, [FileAccess]::Write)
    try {
        foreach ($part in ($magic, $salt, $nonce, $tag, $cipher)) {
            $stream.Write($part, 0, $part.Length)
        }
    } finally { $stream.Dispose() }
    Write-Host "已创建加密备份 $file"
    Write-Host "SHA-256 $fingerprint"
} finally {
    $pass.Dispose()
    if ($aes) { $aes.Dispose() }
    if ($key) { [Array]::Clear($key) }
    if ($plain) { [Array]::Clear($plain) }
}
