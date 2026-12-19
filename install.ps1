# Puts Vibify inside the Spotify app on Windows, using Spicetify (https://spicetify.app).
# It says what it will do and asks before changing anything. Run it again to update or remove Vibify.
param([switch]$Remove, [string]$File)
$ErrorActionPreference = 'Stop'
if (!$File) { $File = Join-Path $PSScriptRoot 'dist\vibify.js' }
$home_ = "$env:APPDATA\Spotify"
$log = New-Object Collections.Generic.List[string]

function Step($text) { Write-Host "`n$text" -ForegroundColor Cyan; $log.Add("== $text") }
function Say($text) { Write-Host $text; $log.Add($text) }
function Ask($text) { (Read-Host "$text (y/n)") -match '^\s*y' }
function Get-Version($path) { if ((Get-Content -LiteralPath $path -TotalCount 60 -ErrorAction Ignore) -join "`n" -match '// VERSION: ([\d.]+)') { [version]$Matches[1] } else { [version]'1.0' } }
function Install-App($id, [switch]$Again) {
    $more = @(); if ($Again) { $more = '--force' }
    winget install --id $id --exact --source winget --accept-source-agreements --accept-package-agreements @more
    $log.Add("winget install $id finished with $LASTEXITCODE")
    if ($LASTEXITCODE) { throw "$id didn't install." }
}
function Find-Spicetify {
    # A program installed a moment ago isn't on this window's path yet.
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine') + ";$env:LOCALAPPDATA\spicetify;$env:LOCALAPPDATA\Microsoft\WinGet\Links;$env:USERPROFILE\.spicetify"
    (Get-Command spicetify -CommandType Application -ErrorAction Ignore | Select-Object -First 1).Source
}
# Where Spicetify keeps its settings and add-ons. Older ones can't say, and use the usual place.
function Get-DataFolder {
    $ErrorActionPreference = 'Continue'
    $said = & $tool path userdata 2>$null | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^[A-Za-z]:\\[^<>|?*]+$' -and (Test-Path -LiteralPath $_) } | Select-Object -Last 1
    if ($said) { $said } else { "$env:APPDATA\spicetify" }
}
# Runs Spicetify, keeps what it said for the report, and says whether it worked.
function Invoke-Spicetify {
    $ErrorActionPreference = 'Continue'
    $log.Add("> spicetify $($args -join ' ')")
    $said = & $tool @args 2>&1 | ForEach-Object { (("$_" -replace '\x1b\[[0-9;]*m', '') -split "[\r\b]")[-1].Trim() } | Where-Object { $_ -match '^(success|warning|error|fatal|panic|info)\b' }
    $worked = $LASTEXITCODE -eq 0
    foreach ($line in $said) { $log.Add("  $line") }
    $worked
}
function Get-Setting($name) { $ErrorActionPreference = 'Continue'; @(& $tool config $name 2>$null | ForEach-Object { "$_".Trim() } | Where-Object { $_ -and $_ -notmatch '^(info|success|warning)\b' }) }
function Set-Setting { [void](Invoke-Spicetify config @args) }

# Vibify is in when Spotify's own files hold this exact copy and load it.
function Test-Added {
    $there = "$home_\Apps\xpui\extensions\vibify.js"; $page = "$home_\Apps\xpui\index.html"
    (Test-Path $there) -and (Test-Path $page) -and ((Get-FileHash $there).Hash -eq (Get-FileHash $File).Hash) -and ((Get-Content $page -Raw) -match 'extensions/vibify\.js')
}
# Other add-ons, an old backup or a Spotify update can each stop Spicetify, so this starts clean, then tries harder.
function Add-ToSpotify {
    $start = $log.Count
    if (Test-Path "$home_\Apps\xpui") { [void](Invoke-Spicetify restore backup apply) } else { [void](Invoke-Spicetify backup apply) }
    if (Test-Added) { return $true }
    if (($log | Select-Object -Skip $start) -match 'Theme ".*" not found') {
        Say "Your theme's files are missing, which stops every add-on, so it's being turned off."
        Set-Setting current_theme '""' color_scheme '""'
    }
    if (Test-Path "$home_\Apps\xpui.spa") { [void](Invoke-Spicetify clear); [void](Invoke-Spicetify backup apply); if (Test-Added) { return $true } }
    Step "Spotify's files were left half-changed by something else, so they're being replaced"
    Get-Process Spotify -ErrorAction Ignore | Stop-Process -Force
    Start-Sleep 1
    if (Test-Path "$home_\Apps.old") { Remove-Item "$home_\Apps.old" -Recurse -Force }
    if (Test-Path "$home_\Apps") { Rename-Item "$home_\Apps" 'Apps.old' }
    try { Install-App 'Spotify.Spotify' -Again } catch { $log.Add("$_") }
    if (!(Test-Path "$home_\Apps\xpui.spa")) {
        # Never leave Spotify worse than it was.
        if (Test-Path "$home_\Apps.old") { if (Test-Path "$home_\Apps") { Remove-Item "$home_\Apps" -Recurse -Force }; Rename-Item "$home_\Apps.old" 'Apps' }
        return $false
    }
    Remove-Item "$home_\Apps.old" -Recurse -Force -ErrorAction Ignore
    [void](Invoke-Spicetify clear); [void](Invoke-Spicetify backup apply)
    Test-Added
}

# Takes every older Vibify out of Spicetify's folder and its settings.
function Remove-OldAddon {
    foreach ($old in Get-ChildItem $extensions -Filter '*.js' -ErrorAction Ignore | Where-Object Name -match 'dividers|vibify') {
        if ((Get-Content -LiteralPath $old.FullName -TotalCount 1) -notmatch 'NAME: (Dividers|Vibify)') { continue }
        Remove-Item -LiteralPath $old.FullName -Force
        $gone.addons++
    }
    foreach ($name in Get-Setting extensions) { if ($name -match '^(dividers|vibify).*\.js$') { Set-Setting extensions "$name-" } }
}
# Old downloads of this installer go to the Recycle Bin. Only files that really are an older Vibify count, never this one.
function Remove-OldDownloads($mine) {
    Add-Type -AssemblyName Microsoft.VisualBasic, System.IO.Compression.FileSystem
    $bin = [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin; $quiet = [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs
    $places = if ($env:VIBIFY_LOOK_IN) { $env:VIBIFY_LOOK_IN } else { (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path; [Environment]::GetFolderPath('Desktop') }
    function Test-OldText($text) { $text.Contains('#:add' + 'on:#') -and $text -match '(?m)^// NAME: (Dividers|Vibify)' -and $(if ($Matches[1] -eq 'Dividers') { $true } elseif ($text -match '(?m)^// VERSION: ([\d.]+)') { [version]$Matches[1] -lt $mine } else { $true }) }
    foreach ($place in $places | Where-Object { $_ -and (Test-Path $_) }) {
        foreach ($zip in Get-ChildItem $place -Filter '*.zip' -File -ErrorAction Ignore | Where-Object Name -match '^(Dividers|Vibify) for Spotify') {
            try {
                $open = [IO.Compression.ZipFile]::OpenRead($zip.FullName)
                try { $entry = $open.Entries | Where-Object Name -match '^Install (Dividers|Vibify)\.cmd$' | Select-Object -First 1; $text = if ($entry) { $r = New-Object IO.StreamReader($entry.Open()); $r.ReadToEnd(); $r.Dispose() } } finally { $open.Dispose() }
                if ($text -and (Test-OldText $text)) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($zip.FullName, $quiet, $bin); $gone.downloads++ }
            } catch { $log.Add("left $($zip.Name): $_") }
        }
        $cmds = @(Get-ChildItem $place -Filter 'Install *.cmd' -File -ErrorAction Ignore) + @(Get-ChildItem $place -Directory -ErrorAction Ignore | Where-Object Name -match '^(Dividers|Vibify) for Spotify' | ForEach-Object { Get-ChildItem $_.FullName -Recurse -Filter 'Install *.cmd' -File -ErrorAction Ignore }) | Where-Object Name -match '^Install (Dividers|Vibify)'
        foreach ($cmd in $cmds | Where-Object { $_.FullName -ne $env:VIBIFY_SELF }) {
            try {
                if (!(Test-OldText ([IO.File]::ReadAllText($cmd.FullName)))) { continue }
                [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($cmd.FullName, $quiet, $bin); $gone.downloads++
                # Its folder goes too, if nothing but the how-to is left in it.
                $folder = $cmd.Directory; $left = @(Get-ChildItem $folder.FullName -Force)
                if ($folder.Name -match '^(Dividers|Vibify) for Spotify' -and !($left | Where-Object Name -ne 'Read me first.txt')) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($folder.FullName, $quiet, $bin) }
            } catch { $log.Add("left $($cmd.Name): $_") }
        }
    }
}
# Turning other add-ons off is remembered, so removing Vibify can turn them back on.
function Disable-Others {
    if (!(Test-Path $memory)) { @{ extensions = @($others); custom_apps = @(Get-Setting custom_apps); current_theme = "$(Get-Setting current_theme)"; color_scheme = "$(Get-Setting color_scheme)" } | ConvertTo-Json | Set-Content $memory -Encoding UTF8 }
    foreach ($name in $others) { Set-Setting extensions "$name-" }
    foreach ($name in Get-Setting custom_apps) { Set-Setting custom_apps "$name-" }
    Set-Setting current_theme '""' color_scheme '""'
}
function Enable-Others {
    if (!(Test-Path $memory)) { return $false }
    $was = Get-Content $memory -Raw | ConvertFrom-Json
    foreach ($name in $was.extensions) { if ($name) { Set-Setting extensions $name } }
    foreach ($name in $was.custom_apps) { if ($name) { Set-Setting custom_apps $name } }
    if ($was.current_theme) { Set-Setting current_theme $was.current_theme }
    if ($was.color_scheme) { Set-Setting color_scheme $was.color_scheme }
    Remove-Item $memory
    $true
}
# A short report without names or folders in it, to send to whoever can help.
function Stop-WithReport($text) {
    $version = if (Test-Path "$home_\Spotify.exe") { (Get-Item "$home_\Spotify.exe").VersionInfo.ProductVersion } else { 'none' }
    $lines = @("Vibify $(Get-Version $File) couldn't be added", "Spotify $version, Spicetify $(if ($tool) { & $tool -v }), Windows $([Environment]::OSVersion.Version)", "Other add-ons: $($others -join ', ')", '') + $log
    $where = if ($env:VIBIFY_SELF) { Split-Path $env:VIBIFY_SELF } else { $env:TEMP }
    $report = Join-Path $where 'Vibify problem.txt'
    (($lines -join "`r`n") -replace [regex]::Escape($env:USERPROFILE), '~' -replace '(?i)[a-z]:\\Users\\[^\\\r\n]+', '~' -replace [regex]::Escape($env:USERNAME), 'me' -replace '\b\d{1,3}(\.\d{1,3}){3}\b(?!\.\d)', '(address)' -replace '([0-9a-f]{1,4}:){4,}[0-9a-f:]+', '(address)') | Set-Content $report -Encoding UTF8
    throw "$text`nWhat happened is in `"Vibify problem.txt`", next to this installer. Send that to whoever gave you Vibify."
}

if (!(Test-Path $File)) { throw 'dist\vibify.js is missing. Keep all the files together.' }
if (([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Don't run this as administrator. Spotify doesn't allow it. Close this and double-click the file normally." }

$tool = Find-Spicetify
$gone = @{ addons = 0; downloads = 0 }; $others = @(); $here = $false
if ($tool) {
    $data = Get-DataFolder
    $extensions = Join-Path $data 'Extensions'; $memory = Join-Path $data 'vibify-others.json'
    $others = @(Get-Setting extensions | Where-Object { $_ -notmatch '^(dividers|vibify).*\.js$' })
    # It used to be called Dividers.
    $here = (Test-Path "$extensions\vibify.js") -or (Test-Path "$extensions\dividers.js")
    if ((Test-Path "$data\dividers-others.json") -and !(Test-Path $memory)) { Rename-Item "$data\dividers-others.json" 'vibify-others.json' }
}

if (!$Remove -and $here) { $Remove = (Read-Host 'Vibify is already in Spotify. Press Enter to update it, or type R to remove it') -match '^\s*r' }
if ($Remove) {
    if (!$here) { 'Vibify is not in Spotify, so there is nothing to remove.'; return }
    Remove-OldAddon
    $back = Enable-Others
    $still = @(Get-Setting extensions) + @(Get-Setting custom_apps) + @(Get-Setting current_theme)
    if ($still) { [void](Invoke-Spicetify restore backup apply); "Vibify is gone. $(if ($back) { 'Your other add-ons are back on' } else { 'Your other add-ons are still there' })." } else { [void](Invoke-Spicetify restore); 'Vibify is gone and Spotify is back to normal.' }
    'Your section playlists are still in your library.'
    return
}

$store = Get-AppxPackage SpotifyAB.SpotifyMusic
$normal = Test-Path "$home_\Spotify.exe"
if ((!$normal -or !$tool) -and !(Get-Command winget -ErrorAction Ignore)) { throw 'This PC is missing App Installer, which this needs. Get "App Installer" from the Microsoft Store, then run this again. Nothing was changed.' }

Step 'This will:'
if (!$normal) {
    if ($store) { '  - remove the Microsoft Store version of Spotify, which is hard to add things to' }
    '  - install the normal version of Spotify (you sign in again; playlists are safe, downloaded songs are not kept)'
}
if ($tool) { '  - update Spicetify, the tool that adds things to Spotify' } else { '  - install Spicetify, a free tool that adds things to Spotify' }
'  - delete older versions of Vibify, which used to be called Dividers'
'  - add Vibify and restart Spotify'
'Spicetify changes the Spotify app, which Spotify does not officially allow. Many people use it, but it is your choice.'
$only = $false
if ($others) {
    Write-Host "`nYou also have: $($others -join ', '). Vibify is made to run next to them." -ForegroundColor Yellow
    $answer = Read-Host 'Go ahead? (y/n, or O to turn your other add-ons and theme off until you remove Vibify)'
    $only = $answer -match '^\s*o'
    if (!$only -and $answer -notmatch '^\s*y') { 'Nothing was changed.'; return }
} elseif (!(Ask 'Go ahead?')) { 'Nothing was changed.'; return }

if (!$normal) {
    Step 'Getting the normal version of Spotify'
    Get-Process Spotify -ErrorAction Ignore | Stop-Process
    # Spotify's setup refuses to run while the Store version is there, so that has to go first.
    if ($store) { $store | Remove-AppxPackage }
    try { Install-App 'Spotify.Spotify' } catch { throw "Spotify didn't install, so Vibify wasn't added. Get Spotify from https://www.spotify.com/download, sign in, then run this again. Your playlists are safe in your account." }
    if (!(Test-Path "$home_\Spotify.exe")) { throw "Spotify installed, but not where Spicetify looks for it. Vibify wasn't added." }
    Start-Process "$home_\Spotify.exe"
    Read-Host "`nSign in to Spotify, wait about a minute, then press Enter here" | Out-Null
}
if (!$tool) {
    Step 'Getting Spicetify'
    Install-App 'Spicetify.Spicetify'
    $tool = Find-Spicetify
    if (!$tool) { throw 'Spicetify was installed, but this window cannot see it yet. Close it, open a new one and run this again.' }
    $data = Get-DataFolder
    $extensions = Join-Path $data 'Extensions'; $memory = Join-Path $data 'vibify-others.json'
} else {
    Step 'Updating Spicetify'
    # An old Spicetify can't handle a new Spotify. It's updated the same way it was installed.
    if ($tool -match 'WinGet') { winget upgrade --id Spicetify.Spicetify --exact --source winget --accept-source-agreements --accept-package-agreements | Out-Null; $log.Add("winget upgrade finished with $LASTEXITCODE") } else { [void](Invoke-Spicetify upgrade) }
    $tool = Find-Spicetify
    Say "Spicetify $(& $tool -v)"
}

Step 'Clearing out older versions of Vibify'
Remove-OldAddon
try { Remove-OldDownloads (Get-Version $File) } catch { $log.Add("$_") }
$all = $gone.addons + $gone.downloads
Say $(if ($all) { "Deleted $all old cop$(if ($all -eq 1) { 'y' } else { 'ies' })$(if ($gone.downloads) { ' (the downloads are in the Recycle Bin)' })." } else { 'None found.' })

Step 'Adding Vibify. This can take a minute'
New-Item -ItemType Directory -Force $extensions | Out-Null
Copy-Item $File "$extensions\vibify.js" -Force
# An older setup can still point at a Spotify that isn't there any more, like the Store one.
Set-Setting spotify_path $home_ prefs_path "$home_\prefs"
if ($only) { Disable-Others }
Set-Setting extensions vibify.js
if (!(Add-ToSpotify)) { Stop-WithReport "Vibify couldn't be added to Spotify." }
Step 'Done. Open any playlist in Spotify and look for the Vibify bar at the bottom.'
'If a Spotify update makes it disappear, run this again.'
