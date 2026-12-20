# Pantheon days and weeks for the helper. Windows PowerShell 5.1.
#
# What it is for: the helper's one way to name a day or find the game's weekly reset, as the page's engine/time.js
# does (localDay, utcDay, weekStart). Stored times are unix milliseconds; a duration is milliseconds unless its name
# says otherwise (...Sec, ...Min).
# What it sends where: nothing; it reads nothing.
# What it refuses: nothing to refuse; a time it is given is taken as unix milliseconds.

Set-StrictMode -Version 2.0

$script:DayMs = 86400000
$script:WeekMs = 7 * 86400000

function Get-PantheonLocalDay {
    # The PC's local day holding a unix-ms time, "2026-12-17" (engine/time.js localDay).
    param([double]$Ms)
    return [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Ms).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
}

function Get-PantheonUtcDay {
    # The UTC day holding a unix-ms time, "2026-12-17" (engine/time.js utcDay; the game's daily reset is 00:00 UTC).
    param([double]$Ms)
    return [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Ms).UtcDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
}

function Get-PantheonWeekStart {
    # Monday 00:00 UTC of the week holding a unix-ms time, in unix ms (engine/time.js weekStart; 1970-01-01 was a Thursday).
    param([double]$Ms)
    $d = [long][Math]::Floor($Ms / $script:DayMs)
    return [long](($d - (((($d - 4) % 7) + 7) % 7)) * $script:DayMs)
}

function Get-PantheonNextUtcDay {
    # The next daily reset (00:00 UTC) after a unix-ms time, in unix ms (engine/time.js nextUtcDay).
    param([double]$Ms)
    return [long](([long][Math]::Floor($Ms / $script:DayMs) + 1) * $script:DayMs)
}

Export-ModuleMember -Function Get-PantheonLocalDay, Get-PantheonUtcDay, Get-PantheonWeekStart, Get-PantheonNextUtcDay
