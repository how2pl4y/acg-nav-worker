#Requires -Version 7.4
using namespace System.Security.Cryptography
using namespace System.IO
param([string]$BackupPath, [string]$SigningDir = 'D:\dev\Echo1017')
. "$PSScriptRoot\signing-common.ps1"

$dir = Resolve-SigningPath $SigningDir
if (!$BackupPath) { $BackupPath = Join-Path $dir $backupName }
$file = Resolve-SigningPath $BackupPath
$names = 'echo.p12', 'echo.cer', 'password.dpapi'
foreach ($name in $names) {
    if (Test-Path -LiteralPath "$dir\$name") { throw "已有 $name，请指定其他恢复目录。" }
}
$size = (Get-Item -LiteralPath $file).Length
if ($size -le 49 -or $size -gt 16MB) { throw '备份文件长度异常。' }
$data = [File]::ReadAllBytes($file)
if ([Text.Encoding]::ASCII.GetString($data, 0, 5) -cne 'ECHO1') { throw '无法识别备份版本。' }
$key = New-BackupKey ([byte[]]$data[5..20])
$plain = [byte[]]::new($data.Length - 49)
try {
    $aes = [AesGcm]::new($key, 16)
    $cipher = [byte[]]::new($plain.Length)
    [Array]::Copy($data, 49, $cipher, 0, $cipher.Length)
    try {
        $aes.Decrypt([byte[]]$data[21..32], $cipher, [byte[]]$data[33..48], $plain, $magic)
    } catch [CryptographicException] { throw '备份口令错误或文件已损坏。' }
    $payload = [Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json
    $store = [Convert]::FromBase64String($payload.store)
    $der = [Convert]::FromBase64String($payload.cert)
    $pass = ConvertTo-SecureString -String $payload.password -AsPlainText -Force
    $fingerprint = Test-SigningPair $store $der $pass
    $protected = ConvertFrom-SecureString $pass
    [Directory]::CreateDirectory($dir) | Out-Null
    $stage = Join-Path $dir ([Path]::GetRandomFileName())
    [Directory]::CreateDirectory($stage) | Out-Null
    $moved = @()
    try {
        [File]::WriteAllBytes("$stage\echo.p12", $store)
        [File]::WriteAllBytes("$stage\echo.cer", $der)
        [File]::WriteAllText("$stage\password.dpapi", $protected)
        foreach ($name in $names) {
            [File]::Move("$stage\$name", "$dir\$name")
            $moved += $name
        }
    } catch {
        foreach ($name in $moved) { [File]::Delete("$dir\$name") }
        throw
    } finally {
        foreach ($name in $names) { [File]::Delete("$stage\$name") }
        [Directory]::Delete($stage)
    }
    Write-Host "已恢复到 $dir，签名密码已由当前 Windows 用户重新加密。"
    Write-Host "SHA-256 $fingerprint"
} finally {
    if ($aes) { $aes.Dispose() }
    if ($pass) { $pass.Dispose() }
    [Array]::Clear($key)
    [Array]::Clear($plain)
}
