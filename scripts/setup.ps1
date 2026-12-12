$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source

function Read-Setting($Name, $Default) {
    $value = Read-Host "$Name [$Default]"
    if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
    return $value.Trim()
}

Push-Location -LiteralPath $projectRoot
try {
    $version = & $node --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(24|26)\.\d+\.\d+$') {
        throw 'Install a current patch of Node.js 24 LTS (recommended) or 26 LTS, then reopen PowerShell.'
    }
    if (-not (Test-Path -LiteralPath 'package-lock.json' -PathType Leaf)) { throw 'The root package-lock.json is missing. Restore it from the repository.' }
    & $npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. Review its errors and your registry access.' }

    if (-not (Test-Path -LiteralPath '.env')) {
        $settings = @{
            DB_ENV = Read-Setting 'Database environment' 'development'
            DB_HOST = Read-Setting 'MySQL host' '127.0.0.1'
            DB_PORT = Read-Setting 'MySQL port' '3306'
            DB_NAME = Read-Setting 'Database name' 'javapro_inventory'
            DB_USER = Read-Setting 'MySQL application account' 'javapro'
        }
        $trust = Read-Setting 'Trust method (RSA or TLS)' 'RSA'
        switch ($trust) {
            'RSA' { $settings.DB_SERVER_PUBLIC_KEY_FILE = Read-Setting 'Trusted server public key path' '.local/mysql-public-key.pem' }
            'TLS' {
                $settings.DB_TLS_CA = Read-Host 'Trusted PEM CA bundle path'
                if ([string]::IsNullOrWhiteSpace($settings.DB_TLS_CA)) { throw 'Provide a trusted PEM CA bundle path for TLS.' }
                $settings.DB_SERVER_PUBLIC_KEY_FILE = ''
            }
            default { throw 'Choose RSA for local development or TLS for a verified TLS deployment.' }
        }
        $inputPassword = Read-Host 'MySQL application account password' -AsSecureString
        try {
            if ($inputPassword.Length -eq 0) { throw 'A MySQL application account password is required.' }
            $settings.DB_PASSWORD = [System.Net.NetworkCredential]::new('', $inputPassword).Password
            foreach ($name in $settings.Keys) {
                [Environment]::SetEnvironmentVariable("JAVAPRO_SETUP_$name", $settings[$name], 'Process')
            }
            & $node 'scripts/create-local-env.mjs'
            if ($LASTEXITCODE -ne 0) { throw 'Could not save configuration. Review the setup guide.' }
        } finally {
            foreach ($name in $settings.Keys) { [Environment]::SetEnvironmentVariable("JAVAPRO_SETUP_$name", $null, 'Process') }
            $settings.Remove('DB_PASSWORD')
            $inputPassword.Dispose()
        }
    } else {
        Write-Host 'Using the existing root .env.'
    }

    & $npm run doctor
    if ($LASTEXITCODE -ne 0) { throw 'Complete the diagnostics above and rerun npm.cmd run doctor. See docs/multi-device-development-setup.md.' }
    Write-Host 'Setup checks passed. Start the application with npm.cmd run dev.'
} finally {
    Pop-Location
}
