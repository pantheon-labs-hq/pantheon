Set-StrictMode -Version Latest
# The line sorter (Get-PantheonLiveLineRule): imported here, as each module only sees what it imports itself.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Live.psm1') -DisableNameChecking
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed
Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move ($script:LogWatchSaveScript)

# Pantheon EE.log watcher (2026-12-12, the owner's ask; dev builds only).
#
# Watches every line the game writes to EE.log, beside Heimdall's live reader (Pantheon.Live.psm1), for three things:
#  1. What we understand: each line is cut down to its type (numbers, ids, long paths and player names taken out),
#     and each type is sorted as read (a live rule takes it), noise or history (named in helper\logwatch-catalog.json),
#     miss (a rule's key is in it but its pattern fails) or unknown. The share of lines of each is the coverage.
#  2. What changes: Heimdall's own events (missions, bosses, downs ...) are copied to a feed with the watcher's own.
#  3. What is not resolved: flags for values read but not translated, contradictions and the like (Get-PantheonLogWatchFlags).
#  4. The log's own words (lexicon.json): the names it uses for places, creatures, scripts, screens, states, game paths
#     and more, each with its category, how often and where it was seen, and its meaning when the log itself gives it
#     (a node from the "Mission name" line before it, a creature from Defense's "Next spawn" line) or Heimdall knows it.
#  5. Situations (situations\): the lines around each kind of moment (a boss, a down, a mission's start or end, a new
#     kind of line ...) filed by the moment and its mission's mode and faction, a few of each kept, for looking up later.
#
# Everything is written under the data folder (%LOCALAPPDATA%\Pantheon\dev-logwatch), never into the repository: the
# examples of lines hold player names. The feed (feed.jsonl, one JSON object a line, numbered) is read with
# tools\Read-PantheonLogWatch.ps1, which keeps each reader's place (readers.json), so a session can catch up on what
# happened since its last look and follow it live.

$script:LogWatchMaxTypes = 20000          # types kept; a full table makes room (Remove-PantheonLogWatchOldTypes)
$script:LogWatchRoomTypes = 12000         # how many are left when it does
$script:LogWatchMaxTerms = 30000          # words kept (lexicon.json); past it room is made (Remove-PantheonLogWatchOldTerms)
$script:LogWatchRoomTerms = 24000
$script:LogWatchExampleChars = 300
# (2026-12-15) Ten minutes, was one. The two files hold every type and word ever seen (10 MB by now), so the helper
# wrote 10 MB a minute for as long as the game ran, and the making of them left 20 to 30 MB for the memory's sweep each
# time: a short halt of the helper, a minute apart. Nothing is lost by the wait: what is news goes to the feed at
# once, a helper that starts reads the whole log again, and a helper that is stopped writes the files as it goes
# (Save-PantheonLogWatchAtStop).
$script:LogWatchSaveMs = 600000           # types.json and lexicon.json are written at most every 10 minutes
$script:LogWatchCoverageMs = 600000       # a coverage line in the feed every 10 minutes while lines come
$script:LogWatchSliceLines = 100    # (2026-12-19, the look waits) sorted in slices of this many, a request waiting stopping the look between two
# (before 2026-12-19: $script:LogWatchLinesPerLook = 1500) lines sorted a look (twice a second), so catching up never holds the helper long. (2026-12-18, wave C) 4000 took 4 to 5 s a look while catching up on a 13 MB log (made-up): every request waited that long, for minutes after a start; with the catalog looked up once per type and 1500 lines, under a second
# (2026-12-19, the look waits) A look now sorts for up to this long (in slices, a request waiting stopping it at once) and
# at most 20,000 lines: the steps for each line are C# now (a 1500-line look took 0.4-0.5 s, now 0.06-0.11), and with
# 1500 a look a 30 MB log took the watcher about 8 minutes to catch up on after a start.
$script:LogWatchLinesPerLook = 20000
$script:LogWatchLookMs = 500
$script:LogWatchFeedMaxBytes = 5MB        # then the feed is moved to feed.1.jsonl and a new one started
$script:LogWatchSituationBefore = 40      # lines (not noise) kept before a moment
$script:LogWatchSituationAfter = 20       # and after it
$script:LogWatchSituationKeep = 6         # examples kept of each situation: the first 3 and the latest 3
# The log's words by category: a pattern whose group 't' is the term. The first that matches a piece of a line wins.
$script:LogWatchTermRules = @(
    @{ cat = 'node'; rx = '\b(?<t>(?:Sol|Clan|Settlement|Tau|Zariman|Entrati|Duviri|Hollvania|Event|Pvp|Dark|Crewship|Sentient|Proxima|Railjack)?Node\d+)\b' }
    @{ cat = 'creature'; rx = '/Npc/(?<t>[A-Za-z_][A-Za-z0-9_]*?)(?:Agent[A-Z]?)?\d*\b' }
    @{ cat = 'avatar'; rx = '\b(?<t>[A-Z][A-Za-z]+?Avatar)\d+\b' }
    @{ cat = 'script'; rx = '\b(?<t>[A-Za-z]\w+)\.lua\b' }
    @{ cat = 'screen'; rx = '\b(?<t>[A-Za-z]\w+)\.swf\b' }
    @{ cat = 'missionType'; rx = '\b(?<t>MT_[A-Z_]+)\b' }
    @{ cat = 'faction'; rx = '\b(?<t>FC_[A-Z_]+)\b' }
    @{ cat = 'state'; rx = '\b(?<t>(?:SS|LS|PM|CS)_[A-Z_]+)\b' }
    @{ cat = 'path'; rx = '(?<t>/Lotus/[A-Za-z]+/[A-Za-z]+(?:/[A-Za-z0-9_]+)*)' }
)
# Creatures the game makes that are not enemies (the owner's Carpo Incursion, 2026-12-12): the player's companion and its
# Void Bond clones, the hound's parts, the pickup guide, and enemies made again when disarmed.
# (2026-12-15) A Kubrow only as a pet (KubrowPet). The Grineer's Drahks are Kubrows by their kind: CombatKubrow (a
# Drahk), FortressCombatKubrow (a Kuva Drahk) and CorruptedCombatKubrow (a Corrupted Drahk) in the page's enemy table,
# and the game makes a plain Kubrow too. With any kind that held the word taken for a companion, each of them was
# flagged as a companion the page shows as an enemy, and the page was right.
$script:LogWatchNotEnemies = '^(ZanukaPet|VoidClone\w*|BryskoHound|\w*HoundPickupGuide|GenericDisarmed|\w*Sentinel\w*|\w*KubrowPet\w*|\w*Kavat\w*|\w*Predasite\w*|\w*Vulpaphyla\w*|\w*MoaPet\w*|\w*Helminth\w*)$'

# The page's own rule for creatures that are not enemies (app\js\engine\enemies.js).
$script:LogWatchPageNotEnemy = $null
# (2026-12-19, the look waits) The term rules as two lists, for Pantheon.LogWatchNames::Terms.
$script:LogWatchTermCats = [string[]]@($script:LogWatchTermRules | ForEach-Object { $_.cat })
$script:LogWatchTermPatterns = [string[]]@($script:LogWatchTermRules | ForEach-Object { $_.rx })
$script:LogWatchInPs = $false   # (2026-12-19) the suite's switch: the per-line steps as PowerShell wrote them, to compare
# Words the name lines can carry that are not players' names.
$script:LogWatchNotNames = @('Player', 'player', 'None', 'none', 'null', 'NULL', 'Host', 'host', 'Client', 'client')
try {
    $ej = Join-Path $PSScriptRoot '..\app\js\engine\enemies.js'
    if (Test-Path -LiteralPath $ej) { $em = [regex]::Match([IO.File]::ReadAllText($ej), 'const NOT_ENEMY = /(.+?)/;'); if ($em.Success) { $script:LogWatchPageNotEnemy = $em.Groups[1].Value } }
} catch { }

# (2026-12-18, helper memory) Player names taken out of a line, the same as one [regex]::Replace a name: each name's
# pattern is made once (the framework keeps only 15, so with a long log's 150 players every pattern was parsed again at
# every line: 0.8 ms a line against 0.2, and the dev copy's queue of lines held a long log for 10 minutes and more), and
# a line without the name is not searched (the pattern only matches where the name is written as it is).
$script:LogWatchNamesType = $null
$script:LogWatchLiveWords = $null   # (2026-12-26) Get-PantheonLiveLineWords, asked for once
function Initialize-PantheonLogWatchNames {
    if ($script:LogWatchNamesType) { return }
    if (-not ('Pantheon.LineQueue' -as [type])) {
        Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Text.RegularExpressions;
namespace Pantheon {
    public static class LogWatchNames {
        static readonly Dictionary<string, Regex> made = new Dictionary<string, Regex>(StringComparer.Ordinal);
        // The names in order, each as the PowerShell loop took it: at least 3 letters, not one of notNames (compared as
        // PowerShell's -notin does: invariant culture, case ignored).
        public static string Replace(string t, string[] names, string[] notNames)
        {
            if (names == null) return t;
            foreach (var n in names)
            {
                if (string.IsNullOrEmpty(n) || n.Length < 3) continue;
                bool not = false;
                if (notNames != null) foreach (var x in notNames) if (string.Equals(n, x, StringComparison.InvariantCultureIgnoreCase)) { not = true; break; }
                if (not || t.IndexOf(n, StringComparison.Ordinal) < 0) continue;
                Regex rx;
                lock (made)
                {
                    if (!made.TryGetValue(n, out rx))
                    {
                        if (made.Count >= 20000) made.Clear();
                        rx = new Regex("(?<![\\w/])" + Regex.Escape(n) + "(?![a-z0-9_])");
                        made[n] = rx;
                    }
                }
                t = rx.Replace(t, "<player>");
            }
            return t;
        }

        // (2026-12-19, the look waits) ConvertTo-PantheonLogWatchType's steps, the same patterns in the same order (a
        // PowerShell -match ignores case; [regex]::Replace and ::Match do not): 0.27 ms a line there, a few us here.
        static readonly Regex TimeRx = new Regex(@"^\s*!?\d+\.\d+\s+");
        static readonly Regex SpaceRx = new Regex(@"^\s", RegexOptions.IgnoreCase);
        static readonly Regex KeyRx = new Regex(@"^\s+([A-Za-z_][\w.]*)\s*=");
        static readonly Regex PingRx = new Regex(@"(ping from \d+ \()[^)]*?( - )");
        static readonly Regex HostRx = new Regex(@"(\(host: \S+, )[^,]+");
        static readonly Regex PathRx = new Regex(@"(/Lotus/[^/\s""']+/[^/\s""']+)/[^\s,;)""'\]]*");
        static readonly Regex GuidRx = new Regex(@"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b");
        static readonly Regex HexRx = new Regex(@"0x[0-9A-Fa-f]+");
        static readonly Regex IdRx = new Regex(@"\b[0-9a-f]{24}\b");
        static readonly Regex NumRx = new Regex(@"-?\d+(?:[.,:]\d+)*");
        public static string TypeOf(string line, string[] names, string[] notNames)
        {
            string t = TimeRx.Replace((line ?? "").TrimEnd(), "");
            if (SpaceRx.IsMatch(t))
            {
                var m = KeyRx.Match(t);
                if (m.Success) return "  " + m.Groups[1].Value + "=*";
                t = "  " + t.Trim();
            }
            t = Replace(t, names, notNames);
            t = PingRx.Replace(t, "$1<player>$2");
            t = HostRx.Replace(t, "$1<player>");
            t = PathRx.Replace(t, "$1/~");
            t = GuidRx.Replace(t, "<guid>");
            t = HexRx.Replace(t, "<hex>");
            t = IdRx.Replace(t, "<id>");
            t = NumRx.Replace(t, "#");
            if (t.Length > 180) t = t.Substring(0, 180) + "...";
            return t;
        }

        // Add-PantheonLogWatchTerms's matches: the script that wrote the line ('' for none), then each rule's terms in
        // order as category, term pairs (terms under 3 letters left out, as there).
        static readonly Regex ScriptRx = new Regex(@"\b([A-Za-z]\w+)\.lua:");
        static readonly Dictionary<string, Regex> ruleRx = new Dictionary<string, Regex>(StringComparer.Ordinal);
        public static string[] Terms(string line, string[] cats, string[] patterns)
        {
            line = line ?? "";
            var o = new List<string>();
            var sm = ScriptRx.Match(line);
            o.Add(sm.Success ? sm.Groups[1].Value : "");
            for (int i = 0; i < patterns.Length; i++)
            {
                Regex rx;
                lock (ruleRx) { if (!ruleRx.TryGetValue(patterns[i], out rx)) { rx = new Regex(patterns[i]); ruleRx[patterns[i]] = rx; } }
                foreach (Match m in rx.Matches(line))
                {
                    string term = m.Groups["t"].Value;
                    if (string.IsNullOrEmpty(term) || term.Length < 3) continue;
                    o.Add(cats[i]); o.Add(term);
                }
            }
            return o.ToArray();
        }

        // Whether Update-PantheonLogWatchContext can take anything from a line: each of its patterns needs "Node",
        // "Mission name: " (both as written: [regex]::Match keeps case) or a line that starts with a space.
        public static bool MayGiveContext(string line)
        {
            if (string.IsNullOrEmpty(line)) return false;
            return line.IndexOf("Node", StringComparison.Ordinal) >= 0 || line.IndexOf("Mission name: ", StringComparison.Ordinal) >= 0 || SpaceRx.IsMatch(line);
        }
    }

    // (2026-12-25, helper memory) types.json and lexicon.json written entry by entry straight to the file. Made as objects
    // and then as one text (ConvertTo-Json), one save of 20,000 types made about 760 MB of throwaway memory, every 10
    // minutes. The tables are the watcher's own: another thread may add to them meanwhile.
    public static class LogWatchFiles
    {
        static object Bare(object v) { return v == null || v is string || v is long ? v : v.GetType().FullName == "System.Management.Automation.PSObject" ? v.ToString() : v; }
        static void Text(System.IO.TextWriter w, object v)
        {
            v = Bare(v); if (v == null) { w.Write("null"); return; }
            string s = v.ToString(); w.Write('"');
            foreach (char c in s)
            {
                if (c == '"' || c == '\\') { w.Write('\\'); w.Write(c); }
                else if (c < 32 || c == 127 || c == '\u2028' || c == '\u2029' || char.IsSurrogate(c)) { w.Write("\\u"); w.Write(((int)c).ToString("x4")); }
                else w.Write(c);
            }
            w.Write('"');
        }
        static long Num(object v) { return v == null ? 0 : Convert.ToInt64(v is long ? v : Bare(v), System.Globalization.CultureInfo.InvariantCulture); }
        static void Pair(System.IO.TextWriter w, string name, object v, bool text, bool first)
        {
            if (!first) w.Write(','); w.Write('"'); w.Write(name); w.Write("\":");
            if (text) Text(w, v); else w.Write(Num(v).ToString(System.Globalization.CultureInfo.InvariantCulture));
        }
        static System.IO.StreamWriter Open(string path) { return new System.IO.StreamWriter(path, false, new System.Text.UTF8Encoding(false), 32768); }

        public static void Types(string path, long now, long overflow, System.Collections.IDictionary counts, System.Collections.IDictionary types, object[] keys)
        {
            var order = new List<KeyValuePair<long, string>>(keys.Length);
            foreach (var k in keys) { var e = k == null ? null : types[k] as System.Collections.IDictionary; if (e != null) order.Add(new KeyValuePair<long, string>(Num(e["count"]), k.ToString())); }
            order.Sort(delegate(KeyValuePair<long, string> x, KeyValuePair<long, string> y) { int c = y.Key.CompareTo(x.Key); return c != 0 ? c : string.CompareOrdinal(x.Value, y.Value); });
            using (var w = Open(path))
            {
                w.Write('{'); Pair(w, "savedAt", now, false, true); Pair(w, "overflow", overflow, false, false); w.Write(",\"counts\":{");
                bool first = true; foreach (System.Collections.DictionaryEntry c in counts) { Pair(w, c.Key.ToString(), c.Value, false, first); first = false; }
                w.Write("},\"types\":["); first = true;
                foreach (var o in order)
                {
                    var e = types[o.Value] as System.Collections.IDictionary; if (e == null) continue;
                    if (!first) w.Write(','); first = false;
                    w.Write('{'); Pair(w, "type", o.Value, true, true); Pair(w, "status", e["status"], true, false); Pair(w, "rule", e["rule"], true, false); Pair(w, "count", e["count"], false, false);
                    Pair(w, "first", e["first"], false, false); Pair(w, "last", e["last"], false, false); Pair(w, "example", e["example"], true, false); w.Write('}');
                }
                w.Write("]}");
            }
        }

        public static void Terms(string path, long now, object[] terms)
        {
            var l = new List<KeyValuePair<long, System.Collections.IDictionary>>(terms.Length);
            foreach (var t in terms) { var e = t as System.Collections.IDictionary; if (e != null) l.Add(new KeyValuePair<long, System.Collections.IDictionary>(Num(e["count"]), e)); }
            l.Sort(delegate(KeyValuePair<long, System.Collections.IDictionary> x, KeyValuePair<long, System.Collections.IDictionary> y)
            {
                int c = string.Compare(Convert.ToString(x.Value["category"]), Convert.ToString(y.Value["category"]), StringComparison.OrdinalIgnoreCase); if (c != 0) return c;
                c = y.Key.CompareTo(x.Key); return c != 0 ? c : string.CompareOrdinal(Convert.ToString(x.Value["term"]), Convert.ToString(y.Value["term"]));
            });
            var cats = new SortedDictionary<string, int[]>(StringComparer.OrdinalIgnoreCase);
            foreach (var t in l) { string k = Convert.ToString(t.Value["category"]); int[] n; if (!cats.TryGetValue(k, out n)) cats[k] = n = new int[2]; n[0]++; if (!string.IsNullOrEmpty(Convert.ToString(t.Value["meaning"]))) n[1]++; }
            using (var w = Open(path))
            {
                w.Write('{'); Pair(w, "savedAt", now, false, true); w.Write(",\"categories\":{"); bool first = true;
                foreach (var c in cats) { if (!first) w.Write(','); first = false; Text(w, c.Key); w.Write(":{"); Pair(w, "terms", (long)c.Value[0], false, true); Pair(w, "withMeaning", (long)c.Value[1], false, false); w.Write('}'); }
                w.Write("},\"terms\":["); first = true;
                foreach (var t in l)
                {
                    var e = t.Value; if (!first) w.Write(','); first = false;
                    w.Write('{'); Pair(w, "term", e["term"], true, true); Pair(w, "category", e["category"], true, false); Pair(w, "meaning", e["meaning"], true, false); Pair(w, "meaningFrom", e["meaningFrom"], true, false);
                    Pair(w, "count", e["count"], false, false); Pair(w, "first", e["first"], false, false); Pair(w, "last", e["last"], false, false); w.Write(",\"scripts\":[");
                    // A term's scripts may be added to meanwhile: their names are copied out first (again, when one was added just then).
                    var names = new List<string>(); var sc = e["scripts"] as System.Collections.IDictionary;
                    for (int i = 0; sc != null && i < 3; i++) { try { names.Clear(); foreach (var k in sc.Keys) if (k != null && k.ToString().Length > 0) names.Add(k.ToString()); break; } catch (InvalidOperationException) { names.Clear(); } }
                    names.Sort(StringComparer.OrdinalIgnoreCase);
                    for (int i = 0; i < names.Count; i++) { if (i > 0) w.Write(','); Text(w, names[i]); }
                    w.Write("]}");
                }
                w.Write("]}");
            }
        }
    }

    // (2026-12-18, helper memory) The lines the live reader gives the watcher, kept as the UTF-8 they were read as and
    // made lines again only when taken: a 54 MB made-up log held as lines was 151 MB, and the dev copy holds the whole
    // log this way after each start until the watcher has sorted it (10 minutes and more). The lines taken are the same
    // strings in the same order; a batch with a line that UTF-8 would not give back the same (a lone surrogate) or that
    // holds a line break is kept as it is.
    public class LineQueue
    {
        static readonly System.Text.UTF8Encoding Utf8 = new System.Text.UTF8Encoding(false);
        readonly Queue<object> chunks = new Queue<object>();
        string[] cur; int curPos; int count;
        public int Count { get { return count; } }
        public void Add(string line) { AddRange(new[] { line }); }
        public void AddRange(string[] lines)
        {
            if (lines == null || lines.Length == 0) return;
            bool plain = true;
            foreach (var l in lines)
            {
                if (l == null) { plain = false; break; }
                for (int i = 0; i < l.Length && plain; i++)
                {
                    char c = l[i];
                    if (c == '\n') plain = false;
                    else if (char.IsHighSurrogate(c)) { if (i + 1 < l.Length && char.IsLowSurrogate(l[i + 1])) i++; else plain = false; }
                    else if (char.IsLowSurrogate(c)) plain = false;
                }
                if (!plain) break;
            }
            if (!plain) { chunks.Enqueue((string[])lines.Clone()); count += lines.Length; return; }
            // Pieces of about 16,000 characters (under 64 KB of UTF-8), so none lands on the large object heap, which is
            // never compacted: a megabyte a piece left the dev copy's memory high after the queue was emptied.
            var sb = new System.Text.StringBuilder();
            int inPiece = 0;
            foreach (var l in lines)
            {
                if (inPiece > 0 && sb.Length + 1 + l.Length > 16000) { chunks.Enqueue(Utf8.GetBytes(sb.ToString())); sb.Length = 0; inPiece = 0; }
                if (inPiece > 0) sb.Append('\n');
                sb.Append(l); inPiece++;
            }
            if (inPiece > 0) chunks.Enqueue(Utf8.GetBytes(sb.ToString()));
            count += lines.Length;
        }
        public string[] Take(int n)
        {
            var o = new List<string>(Math.Max(0, Math.Min(n, count)));
            while (n > 0 && count > 0)
            {
                if (cur == null || curPos >= cur.Length)
                {
                    var c = chunks.Dequeue();
                    var b = c as byte[];
                    cur = b != null ? Utf8.GetString(b).Split('\n') : (string[])c; curPos = 0;
                }
                int m = Math.Min(n, cur.Length - curPos);
                for (int i = 0; i < m; i++) o.Add(cur[curPos + i]);
                curPos += m; n -= m; count -= m;
                if (curPos >= cur.Length) cur = null;
            }
            return o.ToArray();
        }
    }
}
'@
    }
    $script:LogWatchNamesType = [Pantheon.LogWatchNames]
}

$script:ArrivalType = $null
$script:WaitingProbe = $null
function Test-PantheonLogWatchRequestWaiting {
    # (2026-12-19, the look waits) Whether the helper's listener holds a request not taken yet (helper\PantheonClock.cs).
    if ($script:WaitingProbe) { return [bool](& $script:WaitingProbe) }   # (the suite's: a request said to wait)
    if (-not $script:ArrivalType) { $script:ArrivalType = 'Pantheon.Arrival' -as [type]; if (-not $script:ArrivalType) { return $false } }
    return [bool]$script:ArrivalType::Waiting
}

function New-PantheonLogWatchQueue {
    # (2026-12-18, helper memory) The queue of lines from the live reader to the watcher (Pantheon.LineQueue: Add,
    # AddRange, Count, Take), kept as UTF-8.
    Initialize-PantheonLogWatchNames
    return , (New-Object Pantheon.LineQueue)
}

function ConvertTo-PantheonLogWatchType {
    # A line's type: its text without the time, with player names, numbers, ids and the tail of long game paths taken out,
    # so "Spawned 4 RngSentSlotMachine instances" and "... 7 ..." are one type. Lines of a block (indented) keep their key.
    param([string]$Line, [string[]]$Names)
    # (2026-12-19, the look waits) Made by Pantheon.LogWatchNames::TypeOf, these steps written in C#; the steps below
    # are kept as they were, for the suite to compare the two ($script:LogWatchInPs takes them).
    Initialize-PantheonLogWatchNames
    if (-not $script:LogWatchInPs) { return $script:LogWatchNamesType::TypeOf($Line, $Names, [string[]]$script:LogWatchNotNames) }
    $t = [regex]::Replace($Line.TrimEnd(), '^\s*!?\d+\.\d+\s+', '')
    if ($t -match '^\s') {
        $m = [regex]::Match($t, '^\s+([A-Za-z_][\w.]*)\s*=')
        if ($m.Success) { return '  ' + $m.Groups[1].Value + '=*' }
        $t = '  ' + $t.Trim()
    }
    # A name only as a whole word, never inside a game path ("/Lotus/Types/Player/..."), never a common word. (2026-12-13) A
    # name run straight into a capitalised word ("SignalMultiplayerFence(<name>SpawnFriendlyAgent...)") is one too.
    Initialize-PantheonLogWatchNames
    $t = $script:LogWatchNamesType::Replace($t, $Names, [string[]]$script:LogWatchNotNames)
    # Other players' names in matchmaking lines: "Received ping from 12 (SomeName - 40ms)", "(host: <id>, SomeName#...)".
    $t = [regex]::Replace($t, '(ping from \d+ \()[^)]*?( - )', '$1<player>$2')
    $t = [regex]::Replace($t, '(\(host: \S+, )[^,]+', '$1<player>')
    $t = [regex]::Replace($t, '(/Lotus/[^/\s"'']+/[^/\s"'']+)/[^\s,;)"''\]]*', '$1/~')
    $t = [regex]::Replace($t, '\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b', '<guid>')
    $t = [regex]::Replace($t, '0x[0-9A-Fa-f]+', '<hex>')
    $t = [regex]::Replace($t, '\b[0-9a-f]{24}\b', '<id>')
    $t = [regex]::Replace($t, '-?\d+(?:[.,:]\d+)*', '#')
    if ($t.Length -gt 180) { $t = $t.Substring(0, 180) + '...' }
    return $t
}

function Get-PantheonLogWatchCatalog {
    # helper\logwatch-catalog.json: the types we know need nothing from us ('noise'), those the history reader takes
    # ('history') and those to keep an eye on ('watch'), each by its type's start ('prefix') or the whole type ('type').
    param([string]$Path)
    $out = New-Object System.Collections.ArrayList
    if ($Path -and (Test-Path -LiteralPath $Path)) {
        $j = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($e in @($j.entries)) { $get = { param($n) $p = $e.PSObject.Properties[$n]; if ($p) { [string]$p.Value } else { '' } }; [void]$out.Add(@{ prefix = (& $get 'prefix'); type = (& $get 'type'); match = (& $get 'match'); status = (& $get 'status'); note = (& $get 'note') }) }
    }
    return @($out)
}

function Get-PantheonLogWatchCatalogStatus {
    param($Catalog, [string]$Type)
    foreach ($e in $Catalog) {
        if ($e.type -and $Type -eq $e.type) { return $e.status }
        if ($e.prefix -and $Type.StartsWith($e.prefix)) { return $e.status }
        if ($e['match'] -and $Type -match $e['match']) { return $e.status }
    }
    return $null
}

function Get-PantheonLogWatchSaved {
    # The path of types.json or lexicon.json (-Name) to read at a start, or $null. (2026-12-25) When the file is not there
    # but the finished copy a save left beside it (.tmp) is, that copy is put in its place: a save before 2026-12-25 could
    # lose the file and leave only the copy. A copy that does not read as a whole file (a save cut short) is left alone.
    param([string]$Root, [string]$Name)
    $path = Join-Path $Root $Name; $tmp = "$path.tmp"
    if (Test-Path -LiteralPath $path) { return $path }
    if (-not (Test-Path -LiteralPath $tmp)) { return $null }
    try { if (-not ([IO.File]::ReadAllText($tmp) | ConvertFrom-Json).savedAt) { return $null } } catch { return $null }
    try { [IO.File]::Move($tmp, $path); return $path } catch { return $tmp }
}

function New-PantheonLogWatchState {
    # The watcher's state, with the types seen in earlier runs (types.json) and the feed's last number.
    param([string]$Root, [string]$CatalogPath)
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    $w = @{
        root = $Root; catalogPath = $CatalogPath; catalog = @(Get-PantheonLogWatchCatalog -Path $CatalogPath)
        types = @{}; overflow = [long]0; seq = [long]0; savedAt = [long]0; dirty = $false
        counts = @{ read = [long]0; noise = [long]0; history = [long]0; watch = [long]0; miss = [long]0; unknown = [long]0 }
        window = @{ read = [long]0; noise = [long]0; history = [long]0; watch = [long]0; miss = [long]0; unknown = [long]0 }
        windowAt = [long]0; newInWindow = New-Object System.Collections.ArrayList
        caughtUp = $false; lastEventId = [long]0; flagged = @{}; snapshot = $null; outcomeSeenAt = [long]0
        lexicon = @{}; lexiconDirty = $false
        saveJob = $null; saveSpace = $null; saveError = ''   # (2026-12-15) the files being written on a thread of their own
        recent = New-Object System.Collections.Generic.Queue[string]; pending = New-Object System.Collections.ArrayList
        context = @{ mission = $null; node = $null; missionType = $null; faction = $null; tileset = $null; enemySpec = $null; levels = $null }
        startedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    $tp = Get-PantheonLogWatchSaved -Root $Root -Name 'types.json'
    if ($tp) {
        try {
            $j = Get-Content -LiteralPath $tp -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($p in @($j.types)) { $w.types[[string]$p.type] = @{ status = [string]$p.status; rule = [string]$p.rule; count = [long]$p.count; first = [long]$p.first; last = [long]$p.last; example = [string]$p.example; known = $true } }
        } catch { Add-PantheonFault -Step 'Log watcher: its list of lines' -Err $_ }
    }
    $lp = Get-PantheonLogWatchSaved -Root $Root -Name 'lexicon.json'
    if ($lp) {
        try {
            $j = Get-Content -LiteralPath $lp -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($p in @($j.terms)) { $w.lexicon["$($p.category)|$($p.term)"] = @{ term = [string]$p.term; category = [string]$p.category; meaning = [string]$p.meaning; meaningFrom = [string]$p.meaningFrom; count = [long]$p.count; first = [long]$p.first; last = [long]$p.last; scripts = @{} } }
        } catch { Add-PantheonFault -Step 'Log watcher: its list of words' -Err $_ }
    }
    $fp = Join-Path $Root 'feed.jsonl'
    if (Test-Path -LiteralPath $fp) {
        $lastLine = Get-Content -LiteralPath $fp -Tail 1 -Encoding UTF8
        if ($lastLine) { try { $w.seq = [long]($lastLine | ConvertFrom-Json).seq } catch { } }
    }
    return $w
}

function Add-PantheonLogWatchFeed {
    # One entry in the feed: @{ seq; at; kind; text; data }. Kinds: start, caughtUp, event (Heimdall's), state, newType,
    # miss, flag, coverage.
    param($Watch, [long]$At, [string]$Kind, [string]$Text, $Data = $null)
    $Watch.seq++
    $e = [ordered]@{ seq = $Watch.seq; at = $At; kind = $Kind; text = $Text }
    if ($null -ne $Data) { $e.data = $Data }
    $fp = Join-Path $Watch.root 'feed.jsonl'
    if ((Test-Path -LiteralPath $fp) -and (Get-Item -LiteralPath $fp).Length -gt $script:LogWatchFeedMaxBytes) {
        Move-Item -LiteralPath $fp -Destination (Join-Path $Watch.root 'feed.1.jsonl') -Force
    }
    [IO.File]::AppendAllText($fp, (($e | ConvertTo-Json -Compress -Depth 6) + "`n"), (New-Object Text.UTF8Encoding $false))
}

function Remove-PantheonLogWatchOldTypes {
    # (2026-12-25) Makes room in a full table of types: engine lines (noise) go first, the longest unseen first, then the
    # others the same way, until LogWatchRoomTypes are left. A type that comes again is sorted again by the catalog, so
    # only its count is lost. Before, a full table took no new type at all, and it is never emptied: on a watcher kept
    # for two weeks no new kind of line was told for the last 9 days, and 8% of the lines were not counted.
    # Returns how many types went.
    param($Watch)
    $go = $Watch.types.Count - $script:LogWatchRoomTypes
    if ($go -le 0) { return 0 }
    # One text a type, sorted as text: noise first ('0'), then by when it was last seen.
    $order = [string[]]::new($Watch.types.Count); $i = 0
    foreach ($k in $Watch.types.Keys) {
        $e = $Watch.types[$k]
        $order[$i++] = $(if ($e.status -eq 'noise') { '0' } else { '1' }) + ([long]$e.last).ToString('D19') + $k
    }
    [Array]::Sort($order, [StringComparer]::Ordinal)
    for ($i = 0; $i -lt $go; $i++) {
        $k = $order[$i].Substring(20)
        $Watch.types.Remove($k)
        if ($Watch.Contains('catalogOf')) { $Watch['catalogOf'].Remove($k) }
    }
    $Watch.dirty = $true
    return $go
}

function Remove-PantheonLogWatchOldTerms {
    # (2026-12-26) Makes room in the words, which had no limit: those with no known meaning go first, the longest unseen
    # first, then the others the same way. A word that comes again is learnt again. Returns how many went.
    param($Watch)
    if ($Watch.lexicon.Count -le $script:LogWatchMaxTerms) { return 0 }
    $go = $Watch.lexicon.Count - $script:LogWatchRoomTerms
    $order = [string[]]::new($Watch.lexicon.Count); $i = 0
    foreach ($k in $Watch.lexicon.Keys) {
        $e = $Watch.lexicon[$k]
        $order[$i++] = $(if ($e.meaning) { '1' } else { '0' }) + ([long]$e.last).ToString('D19') + $k
    }
    [Array]::Sort($order, [StringComparer]::Ordinal)
    for ($i = 0; $i -lt $go; $i++) { $Watch.lexicon.Remove($order[$i].Substring(20)) }
    $Watch.lexiconDirty = $true
    return $go
}

function Add-PantheonLogWatchLines {
    # Sorts each line by its type. A type is sorted once, from the first line of it seen (a rule, the catalog, or unknown);
    # a type the live rules only miss is sorted again from each new line until one is read.
    # (2026-12-19, the look waits) With -NewTypes the new kinds are added to that list and fed by the caller once its
    # slices are done (Add-PantheonLogWatchNewTypes), as one batch of lines fed them.
    param($Watch, [string[]]$Lines, [long]$NowMs, [string[]]$Names, [System.Collections.ArrayList]$NewTypes)
    if (-not $Watch.Contains('names')) { $Watch.names = @{} }
    # (2026-12-18, wave C) What the catalog says of each type, looked up once per type: the lookup goes through the whole
    # catalog (600 entries, 0.9 ms), and a type nothing reads was looked up again at each of its lines, so catching up on
    # a long log took 4 s a look. Kept for the catalog it was looked up in.
    if (-not $Watch.Contains('catalogOf') -or -not [object]::ReferenceEquals($Watch['catalogFor'], $Watch.catalog)) { $Watch['catalogOf'] = @{}; $Watch['catalogFor'] = $Watch.catalog }
    $catalogOf = $Watch['catalogOf']
    # (a name's case does not count: $newTypes is $NewTypes, so whether one was given is kept apart)
    $feedHere = $null -eq $NewTypes
    if ($feedHere) { $NewTypes = New-Object System.Collections.ArrayList }
    $newTypes = $NewTypes
    $all = $null; $allCount = -1
    # (2026-12-19, the look waits) The C# steps called here, not through the functions (a call costs more than they do).
    Initialize-PantheonLogWatchNames
    $nt = $script:LogWatchNamesType; $notNames = [string[]]$script:LogWatchNotNames; $inPs = [bool]$script:LogWatchInPs
    # (2026-12-26, memory) On the owner's PC one call of a function makes about 26 KB of throwaway memory, and three were made
    # for each line: a line without any of the live reader's words is not asked about, and the words are put away below.
    $cats = $script:LogWatchTermCats; $patterns = $script:LogWatchTermPatterns; $lexicon = $Watch.lexicon
    if ($null -eq $script:LogWatchLiveWords) { $script:LogWatchLiveWords = Get-PantheonLiveLineWords }
    $liveWords = $script:LogWatchLiveWords; $keys = $(if ($inPs -or -not ('Pantheon.LiveKeys' -as [type])) { $null } else { [Pantheon.LiveKeys] })
    foreach ($line in $Lines) {
        if (-not $line -or -not $line.Trim()) { continue }
        # Players' names, learnt from the lines that bring them (a squad joining), before the line is cut to its type.
        $nm = [regex]::Match($line, '(?:JOIN message from |AddSquadMember: |user name=|has new player: |Player name is |CanJoinSquadSession\(|AddPlayerToSession\()(?<n>[^\s,()]+)')
        if ($nm.Success) {
            $who = $nm.Groups['n'].Value -replace '[\uE000-\uF8FF]', ''
            if ($who.Length -ge 3 -and -not $Watch.names.ContainsKey($who)) { $Watch.names[$who] = $true }
        }
        # (2026-12-18, helper memory) Made again only when a name was learnt, not at every line.
        if ($Watch.names.Count -ne $allCount) { $all = [string[]](@($Names) + @($Watch.names.Keys)); $allCount = $Watch.names.Count }
        $t = $(if ($inPs) { ConvertTo-PantheonLogWatchType -Line $line -Names $all } else { $nt::TypeOf($line, $all, $notNames) })
        $e = $Watch.types[$t]
        if (-not $e) {
            if ($Watch.types.Count -ge $script:LogWatchMaxTypes) {
                $gone = Remove-PantheonLogWatchOldTypes -Watch $Watch
                $Watch.overflow += $gone   # (types.json's 'overflow': the types let go of, so far)
                Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'state' -Text "The table of line types was full: $gone of the longest unseen let go of, engine lines first"
            }
            $e = @{ status = $null; rule = $null; count = [long]0; first = $NowMs; last = $NowMs; example = $null; known = $false }
            $Watch.types[$t] = $e
        }
        if (-not $e.status -or $e.status -eq 'miss' -or $e.status -eq 'unknown') {
            $rule = $(if ($keys -and $keys::First($line, $liveWords) -lt 0) { $null } else { Get-PantheonLiveLineRule -Line $line })
            $cat = $catalogOf[$t]
            if ($null -eq $cat) { $cat = [string](Get-PantheonLogWatchCatalogStatus -Catalog $Watch.catalog -Type $t); $catalogOf[$t] = $cat }
            $old = $e.status
            $e.rule = $rule
            $e.status = $(if ($rule -and -not $rule.StartsWith('miss:')) { 'read' } elseif ($cat) { $cat } elseif ($rule) { 'miss' } else { 'unknown' })
            if (-not $e.example -or $e.status -ne $old) { $e.example = $(if ($line.Length -gt $script:LogWatchExampleChars) { $line.Substring(0, $script:LogWatchExampleChars) } else { $line }) }
            if (-not $e.known -and $Watch.caughtUp -and $e.status -in 'unknown', 'miss') {
                [void]$Watch.newInWindow.Add($t)
                $what = $(if ($e.status -eq 'miss') { "A line with the key of rule $($rule.Substring(5)) that its pattern does not read" } else { 'A new kind of line nothing reads' })
                # (2026-12-18) A Nightwalk's Newspaper Clippings write no line known yet (none in the two Nightwalks kept): a
                # new kind of line in one is said to be maybe one, so its situation file is looked at.
                if ($Watch.Contains('live') -and $Watch.live -and $Watch.live.activity -and $Watch.live.activity.Contains('nightwalk') -and $Watch.live.activity['nightwalk']) { $what += ' (in a Nightwalk: maybe a Newspaper Clipping)' }
                [void]$newTypes.Add(@{ kind = $e.status; text = $what; type = $t; example = $e.example })
                if ($Watch.Contains('live') -and $Watch.live) { Start-PantheonLogWatchSituation -Watch $Watch -Live $Watch.live -Kind "new-$($e.status)" -Text "$what`: $t" -NowMs $NowMs }
            }
            $e.known = $true
        }
        $e.count++; $e.last = $NowMs
        $Watch.counts[$e.status]++; $Watch.window[$e.status]++
        $Watch.dirty = $true
        if ($e.status -ne 'noise') {
            if ($inPs -or $nt::MayGiveContext($line)) { Update-PantheonLogWatchContext -Watch $Watch -Line $line }
            if ($inPs) { Add-PantheonLogWatchTerms -Watch $Watch -Line $line -NowMs $NowMs }
            else {
                # as Add-PantheonLogWatchTerms does (the suite compares the two)
                $found = $nt::Terms($line, $cats, $patterns)
                for ($fi = 1; $fi -lt $found.Length; $fi += 2) {
                    $lk = $found[$fi] + '|' + $found[$fi + 1]; $le = $lexicon[$lk]
                    if (-not $le) { $le = @{ term = $found[$fi + 1]; category = $found[$fi]; meaning = ''; meaningFrom = ''; count = [long]0; first = $NowMs; last = $NowMs; scripts = @{} }; $lexicon[$lk] = $le }
                    $le.count++; $le.last = $NowMs
                    if ($found[0] -and $le.scripts.Count -lt 8) { $le.scripts[$found[0]] = $true }
                    $Watch.lexiconDirty = $true
                }
            }
            $masked = $line; foreach ($n in $Names) { if ($n -and $n.Length -ge 3) { $masked = $masked.Replace($n, '<player>') } }
            if ($masked.Length -gt 400) { $masked = $masked.Substring(0, 400) + '...' }
            $Watch.recent.Enqueue($masked); while ($Watch.recent.Count -gt $script:LogWatchSituationBefore) { [void]$Watch.recent.Dequeue() }
            foreach ($p in $Watch.pending) { if ($p.after.Count -lt $script:LogWatchSituationAfter) { [void]$p.after.Add($masked) } }
        }
    }
    if ($feedHere) { Add-PantheonLogWatchNewTypes -Watch $Watch -NowMs $NowMs -NewTypes $newTypes }
}

function Add-PantheonLogWatchNewTypes {
    param($Watch, [long]$NowMs, [System.Collections.ArrayList]$NewTypes)
    # New kinds of line: each fed on its own, or (a burst, as when a player joins) one entry with the first few.
    if ($newTypes.Count -gt 0 -and $newTypes.Count -le 4) { foreach ($n in $newTypes) { Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind $n.kind -Text $n.text -Data ([ordered]@{ type = $n.type; example = $n.example }) } }
    elseif ($newTypes.Count -gt 4) { Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'unknown' -Text "$($newTypes.Count) new kinds of line nothing reads (Read-PantheonLogWatch -Unknown lists them)" -Data ([ordered]@{ type = (@($newTypes | Select-Object -First 6 | ForEach-Object { $_.type }) -join ' || ') }) }
}

function Get-PantheonLogWatchTermsFound {
    # A line's script ('' for none), then each term found with its category, in the rules' order: by
    # Pantheon.LogWatchNames::Terms (2026-12-19, the look waits), or the steps it was written from ($script:LogWatchInPs).
    param([string]$Line)
    Initialize-PantheonLogWatchNames
    if (-not $script:LogWatchInPs) { return , $script:LogWatchNamesType::Terms($Line, $script:LogWatchTermCats, $script:LogWatchTermPatterns) }
    $o = New-Object System.Collections.Generic.List[string]
    $sm = [regex]::Match($Line, '\b([A-Za-z]\w+)\.lua:')
    $o.Add($(if ($sm.Success) { $sm.Groups[1].Value } else { '' }))
    foreach ($r in $script:LogWatchTermRules) {
        foreach ($m in [regex]::Matches($Line, $r.rx)) {
            $term = $m.Groups['t'].Value
            if (-not $term -or $term.Length -lt 3) { continue }
            $o.Add($r.cat); $o.Add($term)
        }
    }
    return , $o.ToArray()
}

function Add-PantheonLogWatchTerms {
    # The log's words in one line into the lexicon, with the script that wrote it (the lines of a block have none).
    param($Watch, [string]$Line, [long]$NowMs)
    $found = Get-PantheonLogWatchTermsFound -Line $Line
    $script = $found[0]
    for ($fi = 1; $fi -lt $found.Length; $fi += 2) {
        $cat = $found[$fi]; $term = $found[$fi + 1]
        $k = "$cat|$term"
        $e = $Watch.lexicon[$k]
        if (-not $e) { $e = @{ term = $term; category = $cat; meaning = ''; meaningFrom = ''; count = [long]0; first = $NowMs; last = $NowMs; scripts = @{} }; $Watch.lexicon[$k] = $e }
        $e.count++; $e.last = $NowMs
        if ($script -and $e.scripts.Count -lt 8) { $e.scripts[$script] = $true }
        $Watch.lexiconDirty = $true
    }
}

function Set-PantheonLogWatchMeaning {
    # A term's meaning, when the log or Heimdall gives it; a meaning taken from Heimdall's data wins over one guessed.
    param($Watch, [string]$Category, [string]$Term, [string]$Meaning, [string]$From)
    if (-not $Term -or -not $Meaning) { return }
    $k = "$Category|$Term"
    $e = $Watch.lexicon[$k]
    if (-not $e) { $e = @{ term = $Term; category = $Category; meaning = ''; meaningFrom = ''; count = [long]0; first = [long]0; last = [long]0; scripts = @{} }; $Watch.lexicon[$k] = $e }
    if ($e.meaning -ne $Meaning) { $e.meaning = $Meaning; $e.meaningFrom = $From; $Watch.lexiconDirty = $true }
}

function Update-PantheonLogWatchContext {
    # What the log says about the mission being loaded: its name, node, type, faction, tileset, enemy set and levels
    # (the "Mission name" line and the MissionInfo block after it). The node's meaning is its mission's name.
    param($Watch, [string]$Line)
    # (2026-12-19, the look waits) A line none of the patterns below can take is left at once (most lines).
    Initialize-PantheonLogWatchNames
    if (-not $script:LogWatchInPs -and -not $script:LogWatchNamesType::MayGiveContext($Line)) { return }
    $c = $Watch.context
    # Other lines that name a node: "EliteAlertMission at SolNode87 (Jupiter - Ganymede)", "Cached mission name=Elara
    # (Jupiter) - Archon Hunt (SolNode100)".
    $nm = [regex]::Match($Line, ' at (?<node>[A-Za-z]*Node\d+) \((?<n>[^)]+)\)')
    if ($nm.Success) { $pp = $nm.Groups['n'].Value -split ' - ', 2; if ($pp.Count -eq 2) { Set-PantheonLogWatchMeaning -Watch $Watch -Category 'node' -Term $nm.Groups['node'].Value -Meaning "$($pp[1]) ($($pp[0]))" -From 'a mission at <node> line' } }
    $nm = [regex]::Match($Line, 'mission name=(?<n>[^=]+?\([^)]+\))[^()]*\((?<node>[A-Za-z]*Node\d+)')
    if ($nm.Success) { Set-PantheonLogWatchMeaning -Watch $Watch -Category 'node' -Term $nm.Groups['node'].Value -Meaning $nm.Groups['n'].Value.Trim() -From 'Cached mission name line' }
    $nm = [regex]::Match($Line, 'NodeRollOver (?<node>[A-Za-z]*Node\d+) - (?<n>.+?)\s*$')   # the star chart's hover
    if ($nm.Success) { $e0 = $Watch.lexicon['node|' + $nm.Groups['node'].Value]; if (-not $e0 -or -not $e0.meaning) { Set-PantheonLogWatchMeaning -Watch $Watch -Category 'node' -Term $nm.Groups['node'].Value -Meaning ((Get-Culture).TextInfo.ToTitleCase($nm.Groups['n'].Value.ToLower())) -From 'star chart hover line' } }
    $m = [regex]::Match($Line, 'Mission name: (?<n>.+?)\s*$')
    if ($m.Success) { $c.mission = $m.Groups['n'].Value; $c.node = $null; $c.missionType = $null; $c.faction = $null; $c.tileset = $null; $c.enemySpec = $null; $c.levels = $null; return }
    if ($Line -match '^\s+(?<k>missionType|faction|levelOverride|enemySpec|minEnemyLevel|maxEnemyLevel|location)=(?<v>\S+)') {
        switch ($Matches.k) {
            'missionType' { $c.missionType = $Matches.v }
            'faction' { $c.faction = $Matches.v }
            'levelOverride' { $c.tileset = ($Matches.v -split '/')[-1] }
            'enemySpec' { $c.enemySpec = ($Matches.v -split '/')[-1] }
            'minEnemyLevel' { $c.levels = "$($Matches.v)-" }
            'maxEnemyLevel' { $c.levels = "$($c.levels)$($Matches.v)" }
            'location' { $c.node = $Matches.v; if ($c.mission) { Set-PantheonLogWatchMeaning -Watch $Watch -Category 'node' -Term $Matches.v -Meaning ($c.mission -replace '\s+-\s+.*$', '') -From 'Mission name line' } }
        }
    }
}

function Get-PantheonLogWatchSituationKey {
    # Where a moment is filed: its kind, then the mission's mode and faction when in one ("boss/extermination-corpus").
    param($Watch, $Live, [string]$Kind)
    $a = $Live.activity
    $mode = $(if ($a -and $a.kind -eq 'mission' -and $a['objective'] -and $a['objective']['mode']) { [string]$a['objective']['mode'] } elseif ($a) { [string]$a.kind } else { 'none' })
    $fac = $(if ($Watch.context.faction) { ($Watch.context.faction -replace '^FC_', '').ToLower() } else { '' })
    $k = "$Kind/$mode$(if ($fac) { "-$fac" })"
    return ($k -replace '[^\w/-]', '_')
}

function Start-PantheonLogWatchSituation {
    # A moment: the lines before it now, those after it as they come; written once enough have come (or 60 s passed).
    param($Watch, $Live, [string]$Kind, [string]$Text, [long]$NowMs)
    $key = Get-PantheonLogWatchSituationKey -Watch $Watch -Live $Live -Kind $Kind
    [void]$Watch.pending.Add(@{ key = $key; text = $Text; at = $NowMs; before = $Watch.recent.ToArray(); after = New-Object System.Collections.ArrayList; context = $Watch.context.Clone() })
}

function Complete-PantheonLogWatchSituations {
    # Writes the moments whose lines after have come; keeps the first 3 and the latest 3 of each kind; index.json lists them.
    param($Watch, [long]$NowMs, [switch]$All)
    $done = @($Watch.pending | Where-Object { $All -or $_.after.Count -ge $script:LogWatchSituationAfter -or ($NowMs - $_.at) -ge 60000 })
    if (-not $done.Count) { return }
    $root = Join-Path $Watch.root 'situations'
    $ip = Join-Path $root 'index.json'
    $index = @{}
    if (Test-Path -LiteralPath $ip) { try { $j = Get-Content -LiteralPath $ip -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $index[$p.Name] = @{ count = [long]$p.Value.count; last = [long]$p.Value.last; files = @($p.Value.files); texts = @($p.Value.texts) } } } catch { } }
    foreach ($s in $done) {
        $dir = Join-Path $root ($s.key -replace '/', '\')
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        $name = [DateTimeOffset]::FromUnixTimeMilliseconds($s.at).ToLocalTime().ToString('yyyy-MM-dd_HHmmss') + '.txt'
        $c = $s.context
        $head = @("# $($s.text)", "# situation: $($s.key)", "# mission: $($c.mission) | node $($c.node) | $($c.missionType) | $($c.faction) | tileset $($c.tileset) | enemies $($c.enemySpec) $($c.levels)", '# ---- before')
        $body = $head + @($s.before) + @('# ---- the moment and after') + @($s.after)
        [IO.File]::WriteAllLines((Join-Path $dir $name), [string[]]$body, (New-Object Text.UTF8Encoding $false))
        $e = $index[$s.key]; if (-not $e) { $e = @{ count = [long]0; last = [long]0; files = @(); texts = @() }; $index[$s.key] = $e }
        $e.count++; $e.last = $s.at; $e.files = @($e.files) + $name; $e.texts = @(@($e.texts) + $s.text | Select-Object -Last 6)
        if ($e.files.Count -gt $script:LogWatchSituationKeep) {
            $drop = $e.files[3]
            Remove-Item -LiteralPath (Join-Path $dir $drop) -ErrorAction SilentlyContinue
            $e.files = @($e.files[0..2]) + @($e.files[4..($e.files.Count - 1)])
        }
        [void]$Watch.pending.Remove($s)
    }
    $doc = [ordered]@{}; foreach ($k in ($index.Keys | Sort-Object)) { $doc[$k] = [ordered]@{ count = $index[$k].count; last = $index[$k].last; files = @($index[$k].files); texts = @($index[$k].texts) } }
    [IO.File]::WriteAllText($ip, ($doc | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
}

function Get-PantheonLogWatchFlags {
    # What is read but not resolved in the live state just now: @(@{ key; text }). The key says what it is about and
    # where (the mission's start), so a flag is fed once.
    param($Live, [long]$NowMs)
    $out = @()
    $a = $Live.activity
    if ($a -and $a['name'] -and [string]$a['name'] -match '^[0-9a-f]{24}$|^[A-Za-z]*Node\d+(_\w+)?$|_HUB$') {
        $out += @{ key = "rawName|$($a['startedAt'])|$($a['name'])"; text = "The $($a['kind']) is shown by its code ($($a['name'])), not a name"; after = 5000 }
    }
    if (-not $a -or $a['kind'] -ne 'mission') { return $out }
    $mk = "$($a['startedAt'])"
    # (2026-12-18, the owner: a Nightwalk is "Not Steel Path") A Nightwalk the live state still holds as Steel Path.
    if ($a.Contains('nightwalk') -and $a['nightwalk'] -and $a['steelPath']) { $out += @{ key = "nightwalkSp|$mk"; text = 'A Nightwalk is held as Steel Path (a Nightwalk is never one)' } }
    foreach ($b in @($(if ($a.Contains('bosses')) { $a['bosses'] } else { @() }))) {
        # Raised when the boss is killed (or has been up 3 minutes) with no level: an Acolyte's own level is only in the
        # log when it damages something, and other bosses' not at all yet.
        if ($null -eq $b['level'] -and $b['spawnedAt'] -and ($b['killedAt'] -or ($NowMs - [long]$b['spawnedAt']) -gt 180000)) { $out += @{ key = "bossLevel|$mk|$($b['name'])|$($b['spawnedAt'])"; text = "$($b['name'])'s level is not known (the log gives an Acolyte's only when it damages something)" } }
    }
    if ($a.Contains('enemies') -and $a['enemies']) {
        # The page drops creatures that are not enemies by its own rule (NOT_ENEMY in app\js\engine\enemies.js); a kind
        # that looks like one of them but slips past that rule would be shown as an enemy.
        $not = @($a['enemies'].Keys | Where-Object { $_ -match $script:LogWatchNotEnemies -and -not ($script:LogWatchPageNotEnemy -and $_ -match $script:LogWatchPageNotEnemy) })
        foreach ($k in $not) { $out += @{ key = "notEnemy|$mk|$k"; text = "$k looks like a companion, clone or summon but the page would show it as an enemy" } }
    }
    # (2026-12-13) An endless mission's reward round (a clock, or a Defense's waves) sets the outcome so far and goes on.
    $ob = $a['objective']
    $endless = $ob -and ($ob['clockAt'] -or ($ob['mode'] -eq 'defense' -and $ob['wave']) -or ($ob['mode'] -eq 'legacyte' -and $ob['detail'] -and $ob['detail']['caught']))
    # (2026-12-15) A mission succeeds when its objective is done and goes on to extraction (a Fornax Spy bounty for 4½
    # minutes, a boss spawning meanwhile): only a failed mission still shown as played is a contradiction.
    if ($a.Contains('outcome') -and $a['outcome'] -and $a['outcome'] -ne 'succeeded' -and $a['state'] -eq 'playing' -and -not $endless) {
        $out += @{ key = "outcomePlaying|$mk"; text = "The mission is $($a['outcome']) but still shown as being played"; after = 90000 }
    }
    # (2026-12-13) A bounty challenge that looks timed with no time limit in Heimdall's table: its countdown cannot show.
    if ($a.Contains('job') -and $a['job'] -and -not $a['job']['limit'] -and [string]$a['job']['key'] -match 'Fast|Timed|Time') { $out += @{ key = "jobLimit|$mk"; text = "The bounty challenge $($a['job']['key']) looks timed, but its limit is not in Heimdall's table (read it off the game's objective line)"; after = 5000 } }
    # (2026-12-13) The faction and levels only once the mission is being played: a long load (50 s for a Fornax bounty)
    # writes MissionInfo only when the level is up, so the wait counts from then.
    # (2026-12-13, corrected 2026-12-18) A Ringway (highway) leg is not flagged: it does write a MissionInfo block (every
    # drive on the logs read since has one, begun from the hub), but the live reader does not take a drive's settings,
    # so a missing faction or levels there is expected, not a fault. Flag it once the live reader reads them.
    $played = ($a['state'] -eq 'playing') -and [string]$a['missionType'] -ne 'MT_HIGHWAY'
    if ($played -and (-not $a.Contains('faction') -or -not $a['faction'])) { $out += @{ key = "faction|$mk"; text = 'The mission''s faction was not read (no MissionInfo faction line, or a new shape of it)'; after = 30000 } }
    if ($played -and (-not $a.Contains('enemyLevels') -or -not $a['enemyLevels'])) { $out += @{ key = "enemyLevels|$mk"; text = 'The mission''s enemy levels were not read (no MissionInfo level lines, or a new shape of them)'; after = 30000 } }
    return $out
}

function Get-PantheonLogWatchSnapshot {
    # The few things whose change is a change of state worth a feed line.
    param($Live)
    $a = $Live.activity
    return [ordered]@{
        kind = $(if ($a) { $a.kind } else { $null }); name = $(if ($a -and $a.Contains('name')) { $a.name } else { $null })
        state = $(if ($a -and $a.Contains('state')) { $a.state } else { $null }); outcome = $(if ($a -and $a.Contains('outcome')) { $a.outcome } else { $null })
        esc = [bool]$Live.escMenuAt; build = $Live.build
    }
}

function Update-PantheonLogWatch {
    # After each look at the log: sorts the new lines, copies Heimdall's new events, notes changes of state and new flags,
    # writes a coverage line and the two files (types.json, lexicon.json) every 10 minutes. MaxMs: how long the lines are sorted (0: LogWatchLookMs).
    param($Watch, $Live, [long]$NowMs, [int]$MaxMs = 0)
    $Watch.live = $Live
    $names = @()
    if ($Live.self) { $names += [string]$Live.self }
    if ($Live.activity -and $Live.activity.Contains('players') -and $Live.activity.players) { $names += @([string]$Live.activity.players -split ',\s*') }
    if ($null -ne $Live.watchBuffer -and $Live.watchBuffer.Count) {
        # (2026-12-19, the look waits) Sorted in slices: a request waiting stops the look after a slice, and the rest
        # waits in the queue for the next look. The new kinds of line are fed once, as from one batch.
        $took = New-Object System.Collections.Generic.List[string]
        $newKinds = New-Object System.Collections.ArrayList
        $lookSw = [System.Diagnostics.Stopwatch]::StartNew()
        while ($Live.watchBuffer.Count -and $took.Count -lt $script:LogWatchLinesPerLook) {
            $n = [math]::Min([math]::Min($Live.watchBuffer.Count, $script:LogWatchSliceLines), $script:LogWatchLinesPerLook - $took.Count)
            if ($Live.watchBuffer -is [System.Collections.Generic.List[string]]) { $part = $Live.watchBuffer.GetRange(0, $n).ToArray(); $Live.watchBuffer.RemoveRange(0, $n) }
            else { $part = $Live.watchBuffer.Take($n) }   # (2026-12-18, helper memory) New-PantheonLogWatchQueue
            Add-PantheonLogWatchLines -Watch $Watch -Lines $part -NowMs $NowMs -Names $names -NewTypes $newKinds
            $took.AddRange([string[]]$part)
            if ($Live.watchBuffer.Count -and (Test-PantheonLogWatchRequestWaiting)) { $Watch['stoppedForRequest'] = [long]$Watch['stoppedForRequest'] + 1; break }
            if ($lookSw.ElapsedMilliseconds -ge $(if ($MaxMs -gt 0) { $MaxMs } else { $script:LogWatchLookMs })) { break }
        }
        Add-PantheonLogWatchNewTypes -Watch $Watch -NowMs $NowMs -NewTypes $newKinds
        $lines = $took.ToArray()
        # (2026-12-16) The same lines to the Duviri Cave roll recorder (a dev tool's, given by the helper); each new roll
        # is in the feed.
        if ($Watch['onLines'] -and $Watch['duviri']) {
            try { foreach ($t in @(& $Watch['onLines'] $Watch['duviri'] $lines $Live)) { Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'duviri' -Text ([string]$t) } }
            catch { if ($Watch['duviriError'] -ne $_.Exception.Message) { $Watch['duviriError'] = $_.Exception.Message; Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'flag' -Text ("The Duviri roll recorder failed: " + $_.Exception.Message) -Data ([ordered]@{ key = 'duviri' }) } }
        }
    }
    $caught = [long]$Live.offset -ge [long]$Live.fileLength -and [long]$Live.fileLength -gt 0 -and ($null -eq $Live.watchBuffer -or $Live.watchBuffer.Count -eq 0)
    if (-not $Watch.caughtUp) {
        if (-not $caught) { return }
        # The log read up to now: what came before is summed up once, not fed line by line.
        $Watch.caughtUp = $true; $Watch.windowAt = $NowMs
        $unk = @($Watch.types.Keys | Where-Object { $Watch.types[$_].status -eq 'unknown' }).Count
        $c = $Watch.counts; $all = [math]::Max(1, $c.read + $c.noise + $c.history + $c.watch + $c.miss + $c.unknown)
        Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'caughtUp' -Text ("The log read up to now: {0:n0} lines, {1}% read by Heimdall, {2}% noise or history, {3}% not read; {4} types nothing reads" -f $all, [math]::Round(100 * $c.read / $all), [math]::Round(100 * ($c.noise + $c.history) / $all), [math]::Round(100 * ($c.miss + $c.unknown + $c.watch) / $all), $unk) -Data ([ordered]@{ counts = $c; types = $Watch.types.Count })
        $Watch.lastEventId = [long]$Live.nextEventId - 1
        foreach ($k in $Watch.window.Keys.Clone()) { $Watch.window[$k] = 0 }
        $Watch.snapshot = Get-PantheonLogWatchSnapshot -Live $Live
    }
    # Heimdall's events since the last look. (2026-12-26) The list is only gone through when a new one was numbered: it was at
    # every look, twice a second, also with the game closed.
    foreach ($ev in $(if (([long]$Live.nextEventId - 1) -gt $Watch.lastEventId) { @($Live.events | Where-Object { [long]$_.id -gt $Watch.lastEventId }) } else { @() })) {
        Add-PantheonLogWatchFeed -Watch $Watch -At ([long]$ev.at) -Kind 'event' -Text ([string]$ev.text) -Data ([ordered]@{ kind = $ev.kind })
        Start-PantheonLogWatchSituation -Watch $Watch -Live $Live -Kind ([string]$ev.kind) -Text ([string]$ev.text) -NowMs $NowMs
        $Watch.lastEventId = [long]$ev.id
    }
    # Changes of state.
    $snap = Get-PantheonLogWatchSnapshot -Live $Live
    $old = $Watch.snapshot
    if ($old) {
        $ch = @($snap.Keys | Where-Object { "$($snap[$_])" -ne "$($old[$_])" })
        if ($ch.Count) {
            $txt = @($ch | ForEach-Object { "$_ $($old[$_]) -> $($snap[$_])" }) -join '; '
            Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'state' -Text $txt -Data $snap
            Start-PantheonLogWatchSituation -Watch $Watch -Live $Live -Kind ('state-' + ($ch -join '-')) -Text $txt -NowMs $NowMs
        }
    }
    $Watch.snapshot = $snap
    # Flags, each once; some only after it has lasted a while.
    foreach ($f in @(Get-PantheonLogWatchFlags -Live $Live -NowMs $NowMs)) {
        if ($Watch.flagged.ContainsKey($f.key)) { continue }
        $after = $(if ($f.Contains('after')) { [long]$f.after } else { 0 })
        $seenKey = "seen|$($f.key)"
        if (-not $Watch.flagged.ContainsKey($seenKey)) { $Watch.flagged[$seenKey] = $NowMs }
        if ($NowMs - [long]$Watch.flagged[$seenKey] -lt $after) { continue }
        $Watch.flagged[$f.key] = $NowMs
        Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'flag' -Text $f.text -Data ([ordered]@{ key = $f.key })
    }
    # Coverage every 10 minutes while lines come.
    $wc = $Watch.window; $wn = $wc.read + $wc.noise + $wc.history + $wc.watch + $wc.miss + $wc.unknown
    if ($wn -gt 0 -and $NowMs - $Watch.windowAt -ge $script:LogWatchCoverageMs) {
        Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'coverage' -Text ("Last {0} min: {1:n0} lines, {2}% read, {3}% noise or history, {4}% not read; {5} new types nothing reads" -f [math]::Round(($NowMs - $Watch.windowAt) / 60000), $wn, [math]::Round(100 * $wc.read / $wn), [math]::Round(100 * ($wc.noise + $wc.history) / $wn), [math]::Round(100 * ($wc.miss + $wc.unknown + $wc.watch) / $wn), $Watch.newInWindow.Count) -Data ([ordered]@{ counts = $wc })
        foreach ($k in $Watch.window.Keys.Clone()) { $Watch.window[$k] = 0 }
        $Watch.newInWindow.Clear(); $Watch.windowAt = $NowMs
    }
    # Meanings Heimdall knows: the creatures Defense's "Next spawn" lines named.
    $a = $Live.activity
    if ($a -and $a.Contains('enemyInfo') -and $a.enemyInfo) { foreach ($k in @($a.enemyInfo.Keys)) { $n = $a.enemyInfo[$k]['name']; if ($n) { Set-PantheonLogWatchMeaning -Watch $Watch -Category 'creature' -Term $k -Meaning $n -From 'Defense Next spawn line' } } }
    Complete-PantheonLogWatchSituations -Watch $Watch -NowMs $NowMs
    if (($Watch.dirty -or $Watch.lexiconDirty) -and $NowMs - $Watch.savedAt -ge $script:LogWatchSaveMs) { Save-PantheonLogWatchTypes -Watch $Watch -NowMs $NowMs -Background }
}

# Makes and writes types.json and lexicon.json from what Save-PantheonLogWatchTypes hands it. It runs either where it
# is called or in a runspace of its own (its text is given to it), so it uses nothing of this module but its C#.
# (2026-12-25) Each finished .tmp is put in place in one step, by Windows' replacing move, tried again for a second while
# another program has a file open. Move-Item -Force deleted the old file first: with the new one held just then (a virus
# scan, say) the move failed, only the .tmp was left, and nothing told of it.
$script:LogWatchSaveScript = {
    param($a)
    $place = {
        param($from, $to)
        for ($i = 1; ; $i++) {
            try { [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($from, $to, $true); return }
            catch { if ($i -ge 20) { throw }; Start-Sleep -Milliseconds 50 }
        }
    }
    try {
        # (2026-12-25, memory) Written entry by entry (Pantheon.LogWatchFiles, above), compact as before.
        $tmp = Join-Path $a.root 'types.json.tmp'
        [Pantheon.LogWatchFiles]::Types($tmp, [long]$a.now, [long]$a.overflow, $a.counts, $a.types, [object[]]$a.typeKeys)
        & $place $tmp (Join-Path $a.root 'types.json')
        $ltmp = Join-Path $a.root 'lexicon.json.tmp'
        [Pantheon.LogWatchFiles]::Terms($ltmp, [long]$a.now, [object[]]$a.terms)
        & $place $ltmp (Join-Path $a.root 'lexicon.json')
    } catch { $a.error = [string]$_.Exception.Message }
    $a.done = $true
}

function Complete-PantheonLogWatchSave {
    # Ends a save that ran on its own thread: its shell is let go and what went wrong, if anything, is kept (saveError).
    param($Watch)
    $job = $Watch['saveJob']
    if (-not $job) { return }
    try { if ($job.Handle.IsCompleted) { [void]$job.Shell.EndInvoke($job.Handle) } else { $job.Shell.Stop() } } catch { }
    try { $job.Shell.Dispose() } catch { }
    $Watch['saveError'] = [string]$job.Arg.error
    if (-not $job.Arg.done -and -not $Watch['saveError']) { $Watch['saveError'] = 'the save did not end' }
    if ($Watch['saveError']) { $Watch.dirty = $true; $Watch.lexiconDirty = $true }   # (2026-12-25) written again at the next save
    $Watch['saveJob'] = $null
}

function Wait-PantheonLogWatchSave {
    # Waits (up to -Ms) for a save started with -Background; $true once none is under way.
    param($Watch, [int]$Ms = 30000)
    $job = $Watch['saveJob']
    if (-not $job) { return $true }
    if (-not $job.Handle.IsCompleted) { [void]$job.Handle.AsyncWaitHandle.WaitOne($Ms) }
    if (-not $job.Handle.IsCompleted) { return $false }
    Complete-PantheonLogWatchSave -Watch $Watch
    return $true
}

function Save-PantheonLogWatchTypes {
    # types.json: every type with its sorting, count, first and last time and an example (local only: examples hold names).
    # lexicon.json: the log's own words.
    # (2026-12-15, the owner: "more resilient to freezing") The two files hold every type and word seen (ten megabytes
    # by now), and making them took the helper a second and a half to two seconds, once a minute, on the thread the
    # overlay's news comes from: the longest halt there was (measured with /api/perf). -Background (the helper's loop):
    # they are made and written on a thread of their own. The tables are handed over as they are (a table can be read
    # by one thread while another writes to it), with the lists of their keys and entries copied first; while one save
    # is still under way the next waits for a later look.
    param($Watch, [long]$NowMs, [switch]$Background)
    Initialize-PantheonLogWatchNames   # the C# that writes the files
    if ($Watch['saveJob']) {
        if (-not $Watch['saveJob'].Handle.IsCompleted) { if ($Background) { return }; [void]$Watch['saveJob'].Handle.AsyncWaitHandle.WaitOne(60000) }
        Complete-PantheonLogWatchSave -Watch $Watch
        # What went wrong with the last save is told in the feed, each different text once.
        if ($Watch['saveError'] -and $Watch['saveErrorTold'] -ne $Watch['saveError']) {
            $Watch['saveErrorTold'] = $Watch['saveError']
            Add-PantheonLogWatchFeed -Watch $Watch -At $NowMs -Kind 'flag' -Text ("The watcher's own files were not written: " + $Watch['saveError']) -Data ([ordered]@{ key = 'save' })
        }
    }
    [void](Remove-PantheonLogWatchOldTerms -Watch $Watch)
    $typeKeys = [object[]]::new($Watch.types.Count); $Watch.types.Keys.CopyTo($typeKeys, 0)
    $terms = [object[]]::new($Watch.lexicon.Count); $Watch.lexicon.Values.CopyTo($terms, 0)
    $arg = @{ root = $Watch.root; now = $NowMs; overflow = $Watch.overflow; counts = $Watch.counts.Clone(); types = $Watch.types; typeKeys = $typeKeys; terms = $terms; error = ''; done = $false }
    $Watch.savedAt = $NowMs; $Watch.dirty = $false; $Watch.lexiconDirty = $false
    if (-not $Background) {
        & $script:LogWatchSaveScript $arg
        if ($arg.error) { throw $arg.error }
        return
    }
    if (-not $Watch['saveSpace']) { $rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $Watch['saveSpace'] = $rs }
    $ps = [powershell]::Create(); $ps.Runspace = $Watch['saveSpace']
    [void]$ps.AddScript($script:LogWatchSaveScript.ToString()).AddArgument($arg)
    $Watch['saveJob'] = @{ Shell = $ps; Handle = $ps.BeginInvoke(); Arg = $arg }
}

function Save-PantheonLogWatchAtStop {
    # (2026-12-15) The helper is being stopped: what the watcher has seen since its last save is written now, since
    # the files are written only every 10 minutes otherwise. A save still under way on its own thread is waited for
    # first. $true when the files were written, $false when nothing was new (or there is no watcher).
    param($Watch, [long]$NowMs)
    if (-not $Watch) { return $false }
    if (-not ($Watch.dirty -or $Watch.lexiconDirty)) { [void](Wait-PantheonLogWatchSave -Watch $Watch -Ms 30000) }
    if (-not ($Watch.dirty -or $Watch.lexiconDirty)) { return $false }   # (a save that failed leaves them to be written now)
    Save-PantheonLogWatchTypes -Watch $Watch -NowMs $NowMs
    return $true
}

function Update-PantheonLogWatchArchive {
    # (2026-12-13, the owner: "make it so this situation doesn't happen again if warframe restarts") Warframe writes
    # EE.log anew each time it starts, and a game's whole log was lost before it could be looked at again. Each launch's
    # log is mirrored here, byte for byte, as it grows: eelog\EE-<launch, UTC>.log, from the "Current time" line at its
    # head. A mirror is appended from its own length, so a helper restarted mid-game neither loses nor repeats a byte.
    # When a new launch starts, the older mirrors are packed (.log.gz); the newest -Keep packed ones stay. Local only:
    # a log holds names and ids.
    # (2026-12-15) Looked at again when the watcher's writing was cut down, and left as it is: the mirror takes about
    # 1 ms every 2 seconds and writes only what the log itself grew by (a tenth of a megabyte a minute; the 10 MB a
    # minute were types.json and lexicon.json), and nothing else keeps a launch's log once the game starts again.
    param($Watch, [string]$LogPath, [long]$NowMs, [int]$Keep = 12, [long]$MaxBytesPerCall = 16MB)
    if (-not $LogPath -or -not (Test-Path -LiteralPath $LogPath)) { return }
    if ($Watch['archiveAt'] -and ($NowMs - [long]$Watch['archiveAt']) -lt 2000) { return }
    $Watch['archiveAt'] = $NowMs
    $dir = Join-Path $Watch.root 'eelog'
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $fs = [IO.File]::Open($LogPath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]'ReadWrite, Delete')
    try {
        $len = $fs.Length
        # A shorter log than last time, or none chosen yet: which launch it is, from its head.
        if (-not $Watch['archivePath'] -or $len -lt [long]$Watch['archiveLogLen']) {
            $headLen = [int][math]::Min($len, 65536); $buf = New-Object byte[] $headLen
            [void]$fs.Seek(0, 'Begin'); $got = $fs.Read($buf, 0, $headLen)
            $head = [Text.Encoding]::UTF8.GetString($buf, 0, $got)
            $hm = [regex]::Match($head, 'Current time: .*?\[UTC: (?<u>[^\]]+)\]')
            if (-not $hm.Success) { return }   # too early in the launch: the next look
            $id = $null
            try { $id = [datetime]::ParseExact(($hm.Groups['u'].Value -replace '\s+', ' ').Trim(), 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture).ToString('yyyy-MM-dd_HHmmss') } catch { $id = ($hm.Groups['u'].Value -replace '[^\w]+', '-') }
            $path = Join-Path $dir "EE-$id.log"
            if ($path -ne $Watch['archivePath']) {
                $Watch['archivePath'] = $path
                # The other launches' mirrors are packed; the oldest packed ones go.
                foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'EE-*.log' | Where-Object { $_.FullName -ne $path })) {
                    try {
                        $in = [IO.File]::OpenRead($old.FullName)
                        try { $out = [IO.File]::Create($old.FullName + '.gz'); try { $gz = New-Object IO.Compression.GZipStream($out, [IO.Compression.CompressionMode]::Compress); try { $in.CopyTo($gz) } finally { $gz.Dispose() } } finally { $out.Dispose() } } finally { $in.Dispose() }
                        Remove-Item -LiteralPath $old.FullName -Force
                    } catch { Add-PantheonFault -Step 'Log watcher: an old log packed' -Err $_ }
                }
                @(Get-ChildItem -LiteralPath $dir -Filter 'EE-*.log.gz' | Sort-Object Name -Descending | Select-Object -Skip $Keep) | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
            }
        }
        $path = $Watch['archivePath']
        $have = $(if (Test-Path -LiteralPath $path) { (Get-Item -LiteralPath $path).Length } else { [long]0 })
        if ($have -gt $len) { return }   # the mirror is ahead of the log: not this launch's (the next look picks again)
        if ($len -gt $have) {
            $n = [long][math]::Min($len - $have, $MaxBytesPerCall)
            [void]$fs.Seek($have, 'Begin')
            $out = [IO.File]::Open($path, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::Read)
            try {
                # (2026-12-26, memory) No larger than what is copied, 64 KB at most: a megabyte was made here every 2 seconds
                # (300 MB in 10 minutes of play), among the large arrays that only a full collection lets go of.
                $buf = New-Object byte[] ([int][math]::Min(65536, $n)); $left = $n
                while ($left -gt 0) { $r = $fs.Read($buf, 0, [int][math]::Min($buf.Length, $left)); if ($r -le 0) { break }; $out.Write($buf, 0, $r); $left -= $r }
            } finally { $out.Dispose() }
        }
        $Watch['archiveLogLen'] = $len
    } finally { $fs.Dispose() }
}

Export-ModuleMember -Function New-PantheonLogWatchQueue, Wait-PantheonLogWatchSave, Save-PantheonLogWatchAtStop, Update-PantheonLogWatchArchive, Add-PantheonLogWatchTerms, Set-PantheonLogWatchMeaning, Update-PantheonLogWatchContext, Start-PantheonLogWatchSituation, Complete-PantheonLogWatchSituations, ConvertTo-PantheonLogWatchType, Get-PantheonLogWatchCatalog, Get-PantheonLogWatchCatalogStatus, New-PantheonLogWatchState, Add-PantheonLogWatchFeed, Add-PantheonLogWatchLines, Get-PantheonLogWatchFlags, Update-PantheonLogWatch, Save-PantheonLogWatchTypes
