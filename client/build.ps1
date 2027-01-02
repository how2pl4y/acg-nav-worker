param([ValidateSet("Windows","Android","Both")]$Platform="Both",
      [string]$SigningDir="D:\dev\Echo1017")
# Requires PowerShell 7.4+, Rust MSVC and Windows C++ build tools, Gradle 8.11.1 and Android SDK 35.
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$dest=[IO.Path]::GetFullPath("$PSScriptRoot\..\outputs")
New-Item -ItemType Directory -Force $dest | Out-Null
Push-Location $PSScriptRoot
try {
    if($Platform -ne "Android"){
        $target="x86_64-pc-windows-msvc"
        $old=$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS
        try {
            $env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS="-C target-feature=+crt-static"
            $base=if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{"$env:TEMP\Echo1017Build\target"}
            cargo build --locked --release --target $target --target-dir $base
            Copy-Item -LiteralPath "$base\$target\release\Echo1017.exe" -Destination $dest -Force
        }finally{$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS=$old}
    }
    if($Platform -ne "Windows"){
        $signer="$env:ANDROID_HOME\build-tools\35.0.0\lib\apksigner.jar"
        if(!(Test-Path $signer)){throw 'Android SDK Build Tools 35.0.0 required'}
        gradle.bat -p android assembleRelease
        $unsigned="android\build\outputs\apk\release\Echo1017-release-unsigned.apk"
        $apk="android\build\outputs\apk\release\Echo1017.apk"
        try{
            $env:ECHO_STORE_PASS=[Net.NetworkCredential]::new('',(Get-Content -LiteralPath "$SigningDir\password.dpapi" | ConvertTo-SecureString)).Password
            java.exe -jar $signer sign --ks "$SigningDir\echo.p12" --ks-key-alias echo --ks-pass env:ECHO_STORE_PASS --v4-signing-enabled false --out $apk $unsigned
        }finally{Remove-Item Env:ECHO_STORE_PASS -ErrorAction SilentlyContinue}
        $report=java.exe -jar $signer verify --verbose --print-certs $apk
        if(!($report -match (Get-FileHash -LiteralPath "$SigningDir\echo.cer").Hash)){throw "Certificate mismatch"}
        Copy-Item -LiteralPath $apk -Destination $dest -Force
    }
}finally{Pop-Location}
