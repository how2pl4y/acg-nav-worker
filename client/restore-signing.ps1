#Requires -Version 7.4
using namespace System.IO
using namespace System.Security.Cryptography.X509Certificates

param([string]$SigningDir = 'D:\dev\Echo1017')
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'DPAPI 需要 Windows，请使用 Windows 上的 PowerShell 7.4 或更高版本。' }

$dir = (Get-Item -LiteralPath $SigningDir).FullName
$root = [Path]::GetFullPath("$PSScriptRoot\..")
if ($dir -eq $root -or $dir.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) {
    throw '请将签名文件放在仓库外。'
}

$store = Join-Path $dir 'echo.p12'
$txt = Join-Path $dir 'password.txt'
$cer = Join-Path $dir 'echo.cer'
$dpapi = Join-Path $dir 'password.dpapi'
foreach ($source in $store, $txt) {
    if (![File]::Exists($source)) { throw "缺少文件 $source" }
}
$password = [File]::ReadAllText($txt).TrimEnd([char[]]"`r`n")
if (!$password -or $password -match '[\r\n]') { throw 'password.txt 应只包含一行密钥库密码。' }
$secure = ConvertTo-SecureString -String $password -AsPlainText -Force
$password = $null
try {
    try {
        $cert = [X509Certificate2]::new($store, $secure, [X509KeyStorageFlags]::EphemeralKeySet)
    } catch { throw '无法打开 echo.p12，请检查密钥库和 password.txt。' }
    if (!$cert.HasPrivateKey) { throw '密钥库缺少签名私钥。' }
    $hash = $cert.GetCertHashString('SHA256')
    if ([File]::Exists($cer) -and (Get-FileHash -LiteralPath $cer).Hash -ne $hash) {
        throw '已有 echo.cer 与密钥库不匹配，未写入文件。请核对后在空目录恢复。'
    }
    $encrypted = ConvertFrom-SecureString $secure
    if (![File]::Exists($cer)) {
        $stream = [File]::Open($cer, [FileMode]::CreateNew)
        try { $stream.Write($cert.RawData, 0, $cert.RawData.Length) }
        finally { $stream.Dispose() }
    }
    # 换机后旧 DPAPI 数据不可用，先写入临时文件再替换。
    $temp = Join-Path $dir ([Path]::GetRandomFileName())
    try {
        [File]::WriteAllText($temp, $encrypted)
        [File]::Move($temp, $dpapi, $true)
    } finally { [File]::Delete($temp) }
    Write-Host "已恢复 $cer 和 $dpapi"
    Write-Host "证书 SHA-256 $hash"
} finally {
    if ($cert) { $cert.Dispose() }
    $secure.Dispose()
}
