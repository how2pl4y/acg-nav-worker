#Requires -Version 7.4
using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates
using namespace System.IO

$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw '请在 Windows PowerShell 7.4+ 中运行，签名密码依赖 Windows DPAPI。' }

function Resolve-SigningPath([string]$Path) {
    $full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    $root = [Path]::GetFullPath("$PSScriptRoot\..") + '\'
    if ($full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
        throw '签名文件和备份必须保存在仓库外。'
    }
    return $full
}

function Test-SigningPair([byte[]]$Store, [byte[]]$Der, [securestring]$Password) {
    $cert = [X509Certificate2]::new($Store, $Password, [X509KeyStorageFlags]::EphemeralKeySet)
    try {
        $fingerprint = [Convert]::ToHexString([SHA256]::HashData($Der))
        if (!$cert.HasPrivateKey -or $cert.GetCertHashString('SHA256') -ne $fingerprint) {
            throw '私钥缺失或签名证书不匹配。'
        }
        return $fingerprint
    } finally { $cert.Dispose() }
}

function New-BackupKey([byte[]]$Salt, [switch]$ConfirmPassword) {
    $secret = Read-Host '输入备份口令' -AsSecureString
    try {
        $text = [Net.NetworkCredential]::new('', $secret).Password
        if ($ConfirmPassword) {
            if ($text.Trim().Length -lt 12) { throw '请使用至少 12 个字符的独立备份口令。' }
            $again = Read-Host '再次输入备份口令' -AsSecureString
            if (!$text.Equals([Net.NetworkCredential]::new('', $again).Password)) {
                throw '两次输入的备份口令不一致。'
            }
        }
        return ,([Rfc2898DeriveBytes]::Pbkdf2($text, $Salt, 600000, [HashAlgorithmName]::SHA256, 32))
    } finally {
        $secret.Dispose()
        if ($ConfirmPassword -and $again) { $again.Dispose() }
    }
}

# ECHO1 | salt (16) | nonce (12) | authentication tag (16) | ciphertext
$magic = [Text.Encoding]::ASCII.GetBytes('ECHO1')
$backupName = 'Echo1017-signing-backup.enc'
