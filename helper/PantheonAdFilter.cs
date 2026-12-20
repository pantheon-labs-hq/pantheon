// Iris's ad and tracker filter (2026-12-19, the owner: "Iris needs every method of blocking ads to be added").
// Compiled at run time by the helper (Add-Type, helper/Pantheon.SiteBrowser.psm1), like the helper's other .cs files.
//
// AdFilter reads filter list text it is given (EasyList-style rules: ||host^, |, *, ^, $options, @@exceptions, /regex/,
// ##selector and #@#selector) and answers, per request, whether to block it. A rule it cannot apply soundly is skipped
// and counted by reason, never guessed at; a rule that would match every address is refused. Lookups are by host
// (a hash of each label suffix) and by a token of each rule, so a request is checked against a handful of rules.
// AdGuard holds the filter in use and the player's switches; AdView is one per web view: WebView2's
// WebResourceRequested event calls it directly (bound by reflection, so this file needs no reference to WebView2), on
// that view's own UI thread, and it answers a blocked request with an empty 204 (a frame: 403).
// Sends nothing, reads no file, writes no file. Never throws into the web view: a fault lets the request through.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Pantheon
{
    public sealed class AdRule
    {
        public string Text;
        public bool Exception, Important, MatchCase, EndAnchor, HostOnly;
        public int Anchor;            // 0 none, 1 the address's start (|), 2 a host label's start (||)
        public string[] Parts;        // the pattern cut at each *, lower case unless MatchCase; ^ kept (a separator or the end)
        public Regex Re;
        public int Types;             // the kinds of request it applies to (AdFilter.T*)
        public int Party;             // 0 any, 1 third-party only, 2 first-party only
        public string[] Domains, NotDomains;
        public string Key;            // the host it is filed under, or the token
    }

    public sealed class AdFilter
    {
        public const int TScript = 1, TImage = 2, TStyle = 4, TObject = 8, TXhr = 16, TFrame = 32, TMedia = 64, TFont = 128,
            TSocket = 256, TPing = 512, TOther = 1024, TPopup = 2048, TDocument = 4096;
        public const int TDefault = 2047;   // a rule with no kind given: every request a page makes (not pop-ups, not the page itself)

        // What was read.
        public int Lines, Comments, Network, Exceptions, Cosmetic, CosmeticExceptions, Skipped, BadFiltered;
        public readonly Dictionary<string, int> SkippedWhy = new Dictionary<string, int>(StringComparer.Ordinal);

        readonly Dictionary<string, List<AdRule>> hostRules = new Dictionary<string, List<AdRule>>(StringComparer.Ordinal);
        readonly Dictionary<string, List<AdRule>> tokenRules = new Dictionary<string, List<AdRule>>(StringComparer.Ordinal);
        readonly List<AdRule> looseRules = new List<AdRule>();
        readonly Dictionary<string, List<AdRule>> exHostRules = new Dictionary<string, List<AdRule>>(StringComparer.Ordinal);
        readonly Dictionary<string, List<AdRule>> exTokenRules = new Dictionary<string, List<AdRule>>(StringComparer.Ordinal);
        readonly List<AdRule> exLooseRules = new List<AdRule>();
        // Hosts whose pages are let alone: @@||host^$document (all), $elemhide (no hiding), $generichide (no generic hiding).
        readonly HashSet<string> docAllow = new HashSet<string>(StringComparer.Ordinal);
        readonly HashSet<string> noHide = new HashSet<string>(StringComparer.Ordinal);
        readonly HashSet<string> noGenericHide = new HashSet<string>(StringComparer.Ordinal);
        // Element hiding.
        readonly HashSet<string> genClasses = new HashSet<string>(StringComparer.Ordinal);
        readonly HashSet<string> genIds = new HashSet<string>(StringComparer.Ordinal);
        readonly List<string> genOther = new List<string>();
        readonly HashSet<string> genOtherSeen = new HashSet<string>(StringComparer.Ordinal);
        readonly HashSet<string> genNot = new HashSet<string>(StringComparer.Ordinal);
        readonly Dictionary<string, List<string>> hideBy = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        readonly Dictionary<string, HashSet<string>> notBy = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);

        static readonly HashSet<string> CommonTokens = new HashSet<string>(new[] { "http", "https", "www", "com", "net", "org", "js", "html", "htm", "php", "png", "jpg", "gif", "css", "cdn", "static", "assets", "img", "images", "wss", "ws" }, StringComparer.Ordinal);
        static readonly string[] Procedural = { ":-abp-", ":has-text(", ":contains(", ":matches-css", ":upward(", ":remove(", ":style(", ":xpath(", ":watch-attr", ":min-text-length", ":others(", ":matches-path(", ":matches-attr(", ":matches-media(", ":matches-prop(", ":spath(", ":remove-attr(", ":remove-class(", ":nth-ancestor(", ":if(", ":if-not(", ":properties(" };
        static readonly string[] CosmeticSeps = { "#@?#", "#@$#", "#@%#", "#@#", "#?#", "#$#", "#%#", "##", "$$", "$@$" };
        static readonly Regex SimpleClass = new Regex("^\\.[A-Za-z_][A-Za-z0-9_-]*$", RegexOptions.CultureInvariant);
        static readonly Regex SimpleId = new Regex("^#[A-Za-z_][A-Za-z0-9_-]*$", RegexOptions.CultureInvariant);
        static readonly Regex DomainList = new Regex("^[a-z0-9.,~*_\\-]*$", RegexOptions.CultureInvariant);
        static readonly Regex HostChars = new Regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", RegexOptions.CultureInvariant);
        static readonly Regex HostsLine = new Regex("^(?:0\\.0\\.0\\.0|127\\.0\\.0\\.1|::1?)\\s+([a-z0-9.-]+)\\s*(?:#.*)?$", RegexOptions.CultureInvariant);

        void Skip(string why) { Skipped++; int n; SkippedWhy.TryGetValue(why, out n); SkippedWhy[why] = n + 1; }

        // ---- Reading lists ----

        // One filter set from list texts (any number; null or empty ones are passed over). Total: never throws.
        public static AdFilter Build(params string[] texts)
        {
            AdFilter f = new AdFilter();
            HashSet<string> bad = new HashSet<string>(StringComparer.Ordinal);
            List<string[]> all = new List<string[]>();
            foreach (string t in texts ?? new string[0])
            {
                if (string.IsNullOrEmpty(t)) continue;
                string[] lines = t.Split('\n');
                all.Add(lines);
                // $badfilter: the same rule without it is dropped, in any list.
                foreach (string raw in lines)
                {
                    if (raw.IndexOf("badfilter", StringComparison.Ordinal) < 0) continue;
                    string l = raw.Trim();
                    int d = l.LastIndexOf('$');
                    if (d < 0) continue;
                    List<string> opts = new List<string>(l.Substring(d + 1).Split(','));
                    if (!opts.Remove("badfilter")) continue;
                    bad.Add(opts.Count > 0 ? l.Substring(0, d) + "$" + string.Join(",", opts.ToArray()) : l.Substring(0, d));
                }
            }
            foreach (string[] lines in all)
                foreach (string raw in lines)
                {
                    try { f.AddLine(raw, bad); } catch { f.Skip("error"); }
                }
            f.Finish();
            return f;
        }

        void AddLine(string raw, HashSet<string> bad)
        {
            string line = raw.Trim();
            if (line.Length == 0) return;
            Lines++;
            if (line[0] == '!' || line[0] == '[' || (line[0] == '#' && !line.StartsWith("##") && !line.StartsWith("#@#"))) { Comments++; return; }
            if (line.Length > 4000) { Skip("too long"); return; }
            if (bad.Contains(line)) { BadFiltered++; return; }
            Match hl = HostsLine.Match(line.ToLowerInvariant());
            if (hl.Success) { string h = hl.Groups[1].Value; if (h == "localhost" || h == "0.0.0.0" || !HostChars.IsMatch(h)) { Comments++; return; } line = "||" + h + "^"; }
            int sepAt = -1; string sep = null;
            for (int i = line.IndexOf('#'); i >= 0 && i < line.Length; i = line.IndexOf('#', i + 1))
            {
                foreach (string s in CosmeticSeps) if (s[0] == '#' && string.CompareOrdinal(line, i, s, 0, s.Length) == 0) { sep = s; break; }
                if (sep != null) { sepAt = i; break; }
            }
            if (sep != null && DomainList.IsMatch(line.Substring(0, sepAt).ToLowerInvariant())) { AddCosmetic(line.Substring(0, sepAt).ToLowerInvariant(), sep, line.Substring(sepAt + sep.Length)); return; }
            if (line.IndexOf("$$", StringComparison.Ordinal) >= 0 || line.IndexOf("$@$", StringComparison.Ordinal) >= 0) { Skip("html filtering"); return; }
            AddNetwork(line);
        }

        void AddCosmetic(string domains, string sep, string sel)
        {
            if (sep != "##" && sep != "#@#") { Skip(sep == "#$#" || sep == "#@$#" ? "snippets or style rules" : sep == "#%#" || sep == "#@%#" ? "scriptlets" : "procedural hiding"); return; }
            sel = sel.Trim();
            if (sel.Length == 0) { Skip("empty selector"); return; }
            if (sel.StartsWith("+js(") || sel.StartsWith("^")) { Skip(sel[0] == '^' ? "html filtering" : "scriptlets"); return; }
            foreach (string p in Procedural) if (sel.IndexOf(p, StringComparison.OrdinalIgnoreCase) >= 0) { Skip("procedural hiding"); return; }
            if (sel.Length > 1000 || sel.IndexOf('{') >= 0 || sel.IndexOf('}') >= 0 || sel.IndexOf("</", StringComparison.Ordinal) >= 0) { Skip("unsafe selector"); return; }
            foreach (char c in sel) if (c < ' ' || c == (char)0x2028 || c == (char)0x2029) { Skip("unsafe selector"); return; }
            bool unhide = sep == "#@#";
            List<string> yes = new List<string>(), no = new List<string>();
            foreach (string d0 in domains.Split(','))
            {
                string d = d0.Trim();
                if (d.Length == 0) continue;
                if (d[0] == '~') { if (d.Length > 1) no.Add(d.Substring(1)); } else yes.Add(d);
            }
            if (unhide)
            {
                CosmeticExceptions++;
                if (yes.Count == 0) genNot.Add(sel);
                foreach (string d in yes) AddTo(notBy, d, sel);
                return;
            }
            Cosmetic++;
            if (yes.Count == 0)
            {
                if (SimpleClass.IsMatch(sel)) genClasses.Add(sel.Substring(1));
                else if (SimpleId.IsMatch(sel)) genIds.Add(sel.Substring(1));
                else if (genOtherSeen.Add(sel)) genOther.Add(sel);
                foreach (string d in no) AddTo(notBy, d, sel);
                return;
            }
            foreach (string d in yes)
            {
                List<string> l;
                if (!hideBy.TryGetValue(d, out l)) { l = new List<string>(); hideBy[d] = l; }
                l.Add(sel);
            }
            foreach (string d in no) AddTo(notBy, d, sel);
        }

        static void AddTo(Dictionary<string, HashSet<string>> map, string key, string val)
        {
            HashSet<string> s;
            if (!map.TryGetValue(key, out s)) { s = new HashSet<string>(StringComparer.Ordinal); map[key] = s; }
            s.Add(val);
        }

        void AddNetwork(string line)
        {
            AdRule r = new AdRule { Text = line, Types = TDefault };
            string p = line;
            if (p.StartsWith("@@")) { r.Exception = true; p = p.Substring(2); }
            // The options: after the last $ (a /regex/ rule: after "/$").
            string opts = null;
            int d = -1;
            // (A rule such as /banner/*$script starts with / but is no regex: its options come after its last $.)
            if (p.StartsWith("/")) { int e = p.LastIndexOf("/$", StringComparison.Ordinal); if (e > 0) d = e + 1; else if (!(p.Length > 2 && p.EndsWith("/"))) d = p.LastIndexOf('$'); }
            else d = p.LastIndexOf('$');
            if (d >= 0) { opts = p.Substring(d + 1); p = p.Substring(0, d); }
            int cosmeticFlags = 0;
            if (opts != null && !ReadOptions(r, opts, ref cosmeticFlags)) return;
            // Exceptions that only switch off hiding, or let a whole page alone, are kept by host.
            if (r.Exception && cosmeticFlags != 0)
            {
                string h = HostOfPattern(p);
                if (h == null) { Skip("page exception without a host"); return; }
                if ((cosmeticFlags & 4) != 0) docAllow.Add(h);
                if ((cosmeticFlags & 2) != 0) noHide.Add(h);
                if ((cosmeticFlags & 1) != 0) noGenericHide.Add(h);
                CosmeticExceptions++;
                if (r.Types == 0) return;   // nothing else in it
            }
            if (r.Types == 0) { Skip("no request kind left"); return; }
            // The pattern.
            if (p.Length > 2 && p[0] == '/' && p[p.Length - 1] == '/')
            {
                string src = p.Substring(1, p.Length - 2);
                try { r.Re = new Regex(src, (r.MatchCase ? RegexOptions.None : RegexOptions.IgnoreCase) | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(20)); }
                catch { Skip("regular expression .NET cannot read"); return; }
                if (!r.Exception && r.Domains == null) { /* a regex block for every page: kept, it names what it blocks */ }
                r.Key = RegexToken(src);
                File(r);
                return;
            }
            if (p.StartsWith("||")) { r.Anchor = 2; p = p.Substring(2); }
            else if (p.StartsWith("|")) { r.Anchor = 1; p = p.Substring(1); }
            if (p.EndsWith("|")) { r.EndAnchor = true; p = p.Substring(0, p.Length - 1); }
            if (!r.MatchCase) p = p.ToLowerInvariant();
            while (p.IndexOf("**", StringComparison.Ordinal) >= 0) p = p.Replace("**", "*");
            if (r.Anchor == 0 && p.StartsWith("*")) p = p.Substring(1);
            if (!r.EndAnchor && p.EndsWith("*")) p = p.Substring(0, p.Length - 1);
            // Never everything: a block rule must say something about the address, or be held to named sites.
            int literal = 0;
            foreach (char c in p) if (c != '*' && c != '^') literal++;
            if (!r.Exception && literal < 4 && r.Domains == null && r.Anchor != 2) { Skip("too broad"); return; }
            r.Parts = p.Split('*');
            // ||host^ and ||host/...: filed under the host.
            if (r.Anchor == 2)
            {
                string first = r.Parts[0];
                int end = 0;
                while (end < first.Length && (char.IsLetterOrDigit(first[end]) || first[end] == '.' || first[end] == '-')) end++;
                string host = first.Substring(0, end);
                bool closed = end < first.Length ? (first[end] == '^' || first[end] == '/' || first[end] == ':') : (r.Parts.Length == 1 && r.EndAnchor);
                if (closed && host.Length > 0 && !host.EndsWith(".") && !host.StartsWith(".") && host.IndexOf('.') > 0)
                {
                    r.Key = host;
                    r.HostOnly = r.Parts.Length == 1 && first == host + "^" && !r.EndAnchor && !r.MatchCase;
                    File(r);
                    return;
                }
                if (!r.Exception && literal < 4 && r.Domains == null) { Skip("too broad"); return; }
            }
            r.Key = PatternToken(r, r.Exception ? exTokenRules : tokenRules);
            File(r);
        }

        static string HostOfPattern(string p)
        {
            if (!p.StartsWith("||")) return null;
            string h = p.Substring(2).ToLowerInvariant();
            int e = 0;
            while (e < h.Length && (char.IsLetterOrDigit(h[e]) || h[e] == '.' || h[e] == '-')) e++;
            string host = h.Substring(0, e);
            string rest = h.Substring(e);
            if (host.IndexOf('.') <= 0 || host.EndsWith(".") || (rest.Length > 0 && rest != "^" && rest != "/" && rest != "^|")) return null;
            return host;
        }

        bool ReadOptions(AdRule r, string opts, ref int cosmeticFlags)
        {
            int yes = 0, no = 0;
            foreach (string o0 in opts.Split(','))
            {
                string o = o0.Trim();
                if (o.Length == 0) continue;
                bool neg = o[0] == '~';
                string name = neg ? o.Substring(1) : o;
                string val = null;
                int eq = name.IndexOf('=');
                if (eq >= 0) { val = name.Substring(eq + 1); name = name.Substring(0, eq); }
                name = name.ToLowerInvariant();
                int t = 0;
                switch (name)
                {
                    case "script": t = TScript; break;
                    case "image": t = TImage; break;
                    case "stylesheet": case "css": t = TStyle; break;
                    case "object": case "object-subrequest": t = TObject; break;
                    case "xmlhttprequest": case "xhr": t = TXhr; break;
                    case "subdocument": case "frame": t = TFrame; break;
                    case "media": t = TMedia; break;
                    case "font": t = TFont; break;
                    case "websocket": t = TSocket; break;
                    case "ping": case "beacon": t = TPing; break;
                    case "other": t = TOther; break;
                    case "popup": case "popunder": t = TPopup; break;
                    case "document": case "doc":
                        if (r.Exception && !neg) { cosmeticFlags |= 4; continue; }
                        t = TDocument; break;
                    case "all": t = TDefault | TPopup | TDocument; break;
                    case "third-party": case "3p": r.Party = neg ? 2 : 1; continue;
                    case "first-party": case "1p": r.Party = neg ? 1 : 2; continue;
                    case "match-case": r.MatchCase = !neg; continue;
                    case "important": r.Important = true; continue;
                    case "generichide": case "ghide": if (!r.Exception) { Skip("hiding switch on a block rule"); return false; } cosmeticFlags |= 1; continue;
                    case "elemhide": case "ehide": if (!r.Exception) { Skip("hiding switch on a block rule"); return false; } cosmeticFlags |= 2; continue;
                    case "specifichide": case "shide": if (!r.Exception) { Skip("hiding switch on a block rule"); return false; } cosmeticFlags |= 8; continue;
                    case "domain": case "from":
                        if (string.IsNullOrEmpty(val)) { Skip("empty domain option"); return false; }
                        List<string> ds = new List<string>(), nds = new List<string>();
                        foreach (string x0 in val.ToLowerInvariant().Split('|'))
                        {
                            string x = x0.Trim();
                            if (x.Length == 0) continue;
                            if (x[0] == '~') { if (x.Length > 1) nds.Add(x.Substring(1)); } else ds.Add(x);
                        }
                        foreach (string x in ds) if (x.StartsWith("/")) { Skip("regular expression domain"); return false; }
                        if (ds.Count > 0) r.Domains = ds.ToArray();
                        if (nds.Count > 0) r.NotDomains = nds.ToArray();
                        continue;
                    default:
                        Skip("option " + name);
                        return false;
                }
                if (neg) no |= t; else yes |= t;
            }
            if (cosmeticFlags != 0 && yes == 0 && no == 0) { r.Types = 0; return true; }
            if (cosmeticFlags != 0 && (cosmeticFlags & 4) != 0 && yes == 0) { r.Types = 0; return true; }
            r.Types = (yes != 0 ? yes : TDefault) & ~no;
            if (yes == 0 && no != 0) r.Types = TDefault & ~no;
            return true;
        }

        static bool IsTokenChar(char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '%' || (c >= 'A' && c <= 'Z'); }

        // The token of the pattern that must stand whole in a matching address (bounded on both sides by a character
        // that is not one: a separator, ^, the start of a host, the address's start or end), or null. Of those, the one
        // fewest rules are filed under so far, then the longest: one word many rules share would make one long list.
        static string PatternToken(AdRule r, Dictionary<string, List<AdRule>> filed)
        {
            string best = null;
            int bestCount = int.MaxValue;
            for (int pi = 0; pi < r.Parts.Length; pi++)
            {
                string part = r.Parts[pi];
                int i = 0;
                while (i < part.Length)
                {
                    if (!IsTokenChar(part[i])) { i++; continue; }
                    int s = i;
                    while (i < part.Length && IsTokenChar(part[i])) i++;
                    bool left = s > 0 || (pi == 0 && r.Anchor != 0);
                    bool right = i < part.Length || (pi == r.Parts.Length - 1 && r.EndAnchor);
                    if (!left || !right) continue;
                    string tok = part.Substring(s, i - s).ToLowerInvariant();
                    if (tok.Length < 2 || CommonTokens.Contains(tok)) continue;
                    List<AdRule> have;
                    int count = filed != null && filed.TryGetValue(tok, out have) ? have.Count : 0;
                    if (best == null || count < bestCount || (count == bestCount && tok.Length > best.Length)) { best = tok; bestCount = count; }
                }
            }
            return best;
        }

        // A token a regular expression must contain whole, when it can be told for sure (no alternation, groups or
        // classes; bounded by escaped or plain separators, not followed by a repeat), or null.
        static string RegexToken(string src)
        {
            if (src.IndexOf('|') >= 0 || src.IndexOf('(') >= 0 || src.IndexOf('[') >= 0) return null;
            string best = null;
            int i = 0;
            while (i < src.Length)
            {
                if (src[i] == '\\') { i += 2; continue; }
                if (!IsTokenChar(src[i])) { i++; continue; }
                int s = i;
                while (i < src.Length && IsTokenChar(src[i])) i++;
                bool left = (s >= 2 && src[s - 2] == '\\' && !char.IsLetterOrDigit(src[s - 1])) || (s >= 1 && "-=&,_:;~!@#/".IndexOf(src[s - 1]) >= 0 && (s < 2 || src[s - 2] != '\\'));
                bool right = i < src.Length && ((src[i] == '\\' && i + 1 < src.Length && !char.IsLetterOrDigit(src[i + 1])) || "-=&,_:;~!@#/".IndexOf(src[i]) >= 0);
                if (i < src.Length && "?*+{".IndexOf(src[i]) >= 0) right = false;
                if (s > 0 && src[s - 1] == '\\') left = false;
                if (!left || !right) continue;
                string tok = src.Substring(s, i - s).ToLowerInvariant();
                if (tok.Length < 3 || CommonTokens.Contains(tok)) continue;
                if (best == null || tok.Length > best.Length) best = tok;
            }
            return best;
        }

        // Addresses no list means to block: a block rule for every page that matches one of them is refused.
        static readonly string[] Probes = { "https://example.com/", "https://www.example.org/index.html?page=1", "https://cdn.example.net/static/app.js", "https://example.com/images/logo.png", "https://api.example.com/v1/items" };

        void File(AdRule r)
        {
            if (!r.Exception && r.Domains == null)
                foreach (string probe in Probes)
                {
                    string lp = probe.ToLowerInvariant();
                    int phs, phe;
                    HostOf(lp, out phs, out phe);
                    if (PatternMatches(r, lp, probe, phs, phe)) { Skip("too broad"); return; }
                }
            if (r.Exception) Exceptions++; else Network++;
            bool byHost = r.Re == null && r.Anchor == 2 && r.Key != null && r.Key.IndexOf('.') > 0 && r.Parts != null && r.Parts[0].StartsWith(r.Key);
            Dictionary<string, List<AdRule>> map = byHost ? (r.Exception ? exHostRules : hostRules) : (r.Exception ? exTokenRules : tokenRules);
            if (r.Key == null) { (r.Exception ? exLooseRules : looseRules).Add(r); return; }
            List<AdRule> l;
            if (!map.TryGetValue(r.Key, out l)) { l = new List<AdRule>(1); map[r.Key] = l; }
            l.Add(r);
        }

        void Finish()
        {
            foreach (string sel in genNot)
            {
                if (SimpleClass.IsMatch(sel)) genClasses.Remove(sel.Substring(1));
                else if (SimpleId.IsMatch(sel)) genIds.Remove(sel.Substring(1));
                else if (genOtherSeen.Remove(sel)) genOther.Remove(sel);
            }
        }

        // ---- Matching ----

        // The host of an http(s) or ws(s) address in lower case, and where it is in the address; false for anything else.
        public static bool HostOf(string lower, out int start, out int end)
        {
            start = end = -1;
            int s;
            if (lower.StartsWith("https://")) s = 8; else if (lower.StartsWith("http://")) s = 7;
            else if (lower.StartsWith("wss://")) s = 6; else if (lower.StartsWith("ws://")) s = 5; else return false;
            int e = s;
            while (e < lower.Length && lower[e] != '/' && lower[e] != '?' && lower[e] != '#') e++;
            int at = lower.LastIndexOf('@', e - 1, e - s);
            if (at >= 0) s = at + 1;
            int colon = lower.IndexOf(':', s, e - s);
            if (lower.Length > s && lower[s] == '[') return false;   // an IP v6 address: never a listed ad host
            start = s; end = colon >= 0 ? colon : e;
            if (end > start && lower[end - 1] == '.') end--;
            return end > start;
        }

        // The part of a host a site is registered under (two labels; three under co.uk-style names). Rough on purpose:
        // used only to tell a third-party request from the page's own.
        public static string SiteOf(string host)
        {
            if (string.IsNullOrEmpty(host)) return "";
            string[] l = host.Split('.');
            if (l.Length <= 2) return host;
            string sld = l[l.Length - 2];
            bool cc = l[l.Length - 1].Length == 2 && (sld == "co" || sld == "com" || sld == "net" || sld == "org" || sld == "gov" || sld == "edu" || sld == "ac" || sld == "ne" || sld == "or" || sld == "go");
            int keep = cc ? 3 : 2;
            return string.Join(".", l, l.Length - keep, keep);
        }

        static bool OnDomain(string host, string d)
        {
            if (d.EndsWith(".*"))
            {
                string b = d.Substring(0, d.Length - 2);
                return ("." + host + ".").IndexOf("." + b + ".", StringComparison.Ordinal) >= 0;
            }
            return host == d || (host.Length > d.Length && host.EndsWith(d, StringComparison.Ordinal) && host[host.Length - d.Length - 1] == '.');
        }

        static bool Applies(AdRule r, int type, bool third, string pageHost)
        {
            if (type == TDocument || type == TPopup)
            {
                // A page of its own (a navigation or a pop-up): only rules that say so, or a whole host listed alone.
                if ((r.Types & type) == 0 && !(r.HostOnly && (r.Types & TDefault) == TDefault)) return false;
            }
            else if ((r.Types & type) == 0) return false;
            if (r.Party == 1 && !third) return false;
            if (r.Party == 2 && third) return false;
            if (r.NotDomains != null) foreach (string d in r.NotDomains) if (OnDomain(pageHost, d)) return false;
            if (r.Domains != null)
            {
                bool any = false;
                foreach (string d in r.Domains) if (OnDomain(pageHost, d)) { any = true; break; }
                if (!any) return false;
            }
            return true;
        }

        static bool IsSep(char c) { return !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == '%'); }

        // How many characters the part matches at pos (^ matches a separator, or the end with none), or -1.
        static int SegAt(string seg, string s, int pos)
        {
            int j = pos;
            for (int k = 0; k < seg.Length; k++)
            {
                char c = seg[k];
                if (c == '^')
                {
                    if (j == s.Length) continue;
                    if (!IsSep(s[j])) return -1;
                    j++;
                }
                else
                {
                    if (j >= s.Length || s[j] != c) return -1;
                    j++;
                }
            }
            return j - pos;
        }

        static int Find(string seg, string s, int from, out int len)
        {
            len = 0;
            if (seg.Length == 0) return from;
            char first = seg[0];
            for (int q = from; q <= s.Length; q++)
            {
                if (first != '^') { q = s.IndexOf(first, q); if (q < 0) return -1; }
                int n = SegAt(seg, s, q);
                if (n >= 0) { len = n; return q; }
            }
            return -1;
        }

        // The parts in order from pos; the first at pos exactly when anchored; the last at the end when EndAnchor.
        static bool Glob(string[] parts, string s, int pos, bool firstAnchored, bool endAnchor)
        {
            for (int i = 0; i < parts.Length; i++)
            {
                string seg = parts[i];
                bool last = i == parts.Length - 1;
                if (i == 0 && firstAnchored)
                {
                    int n = SegAt(seg, s, pos);
                    if (n < 0) return false;
                    pos += n;
                    if (last && endAnchor && pos != s.Length) return false;
                    continue;
                }
                if (last && endAnchor)
                {
                    for (int q = s.Length; q >= pos; q--) { int n = SegAt(seg, s, q); if (n >= 0 && q + n == s.Length) return true; }
                    return false;
                }
                int len;
                int at = Find(seg, s, pos, out len);
                if (at < 0) return false;
                pos = at + len;
            }
            return true;
        }

        static bool PatternMatches(AdRule r, string lower, string url, int hs, int he)
        {
            if (r.Re != null)
            {
                try { return r.Re.IsMatch(url); } catch { return false; }
            }
            string s = r.MatchCase ? url : lower;
            if (r.Anchor == 1) return Glob(r.Parts, s, 0, true, r.EndAnchor);
            if (r.Anchor == 2)
            {
                if (Glob(r.Parts, s, hs, true, r.EndAnchor)) return true;
                for (int i = hs; i < he; i++) if (s[i] == '.' && Glob(r.Parts, s, i + 1, true, r.EndAnchor)) return true;
                return false;
            }
            return Glob(r.Parts, s, 0, false, r.EndAnchor);
        }

        static AdRule FirstIn(List<AdRule> list, string lower, string url, int hs, int he, int type, bool third, string pageHost, bool wantImportant)
        {
            if (list == null) return null;
            foreach (AdRule r in list)
            {
                if (wantImportant && !r.Important) continue;
                if (!Applies(r, type, third, pageHost)) continue;
                if (r.HostOnly || PatternMatches(r, lower, url, hs, he)) return r;
            }
            return null;
        }

        AdRule Find(bool exception, string lower, string url, int hs, int he, string host, int type, bool third, string pageHost, bool wantImportant)
        {
            Dictionary<string, List<AdRule>> byHost = exception ? exHostRules : hostRules;
            Dictionary<string, List<AdRule>> byToken = exception ? exTokenRules : tokenRules;
            List<AdRule> loose = exception ? exLooseRules : looseRules;
            List<AdRule> l;
            // Every label suffix of the host: a.b.example.com, b.example.com, example.com, com.
            for (int i = -1; ; )
            {
                if (byHost.TryGetValue(i < 0 ? host : host.Substring(i + 1), out l))
                {
                    AdRule r = FirstIn(l, lower, url, hs, he, type, third, pageHost, wantImportant);
                    if (r != null) return r;
                }
                i = host.IndexOf('.', i + 1);
                if (i < 0) break;
            }
            // Every token of the address.
            int k = 0;
            while (k < lower.Length)
            {
                if (!IsTokenChar(lower[k])) { k++; continue; }
                int s = k;
                while (k < lower.Length && IsTokenChar(lower[k])) k++;
                if (k - s < 2 || !byToken.TryGetValue(lower.Substring(s, k - s), out l)) continue;
                AdRule r = FirstIn(l, lower, url, hs, he, type, third, pageHost, wantImportant);
                if (r != null) return r;
            }
            return FirstIn(loose, lower, url, hs, he, type, third, pageHost, wantImportant);
        }

        // The rule that blocks this request, or null (none, or an exception lets it through: in exception, when given).
        // type: one of T*; pageHost: the host of the page the request is for ('' when not known).
        public AdRule Match(string url, string pageHost, int type)
        {
            AdRule ex;
            return Match(url, pageHost, type, out ex);
        }

        public AdRule Match(string url, string pageHost, int type, out AdRule exception)
        {
            exception = null;
            if (string.IsNullOrEmpty(url) || url.Length > 8192) return null;
            string lower = url.ToLowerInvariant();
            int hs, he;
            if (!HostOf(lower, out hs, out he)) return null;
            string host = lower.Substring(hs, he - hs);
            pageHost = (pageHost ?? "").ToLowerInvariant();
            if (pageHost.Length > 0 && PageAllowed(pageHost)) return null;
            bool third = pageHost.Length > 0 && SiteOf(host) != SiteOf(pageHost);
            AdRule hit = Find(false, lower, url, hs, he, host, type, third, pageHost, false);
            if (hit == null) return null;
            if (hit.Important) return hit;
            exception = Find(true, lower, url, hs, he, host, type, third, pageHost, false);
            return exception == null ? hit : null;
        }

        // Whether a page on this host is let alone by the lists themselves (@@||host^$document).
        public bool PageAllowed(string pageHost) { return HostIn(docAllow, pageHost); }

        static bool HostIn(HashSet<string> set, string host)
        {
            if (set.Count == 0 || string.IsNullOrEmpty(host)) return false;
            for (int i = -1; ; )
            {
                if (set.Contains(i < 0 ? host : host.Substring(i + 1))) return true;
                i = host.IndexOf('.', i + 1);
                if (i < 0) return false;
            }
        }

        // ---- Element hiding ----

        static bool Relevant(string key, string[] bases)
        {
            if (bases == null) return true;
            foreach (string b in bases)
            {
                if (string.IsNullOrEmpty(b)) continue;
                if (OnDomain(b, key) || OnDomain(key, b)) return true;
                if (key.EndsWith(".*") && ("." + b + ".").IndexOf("." + key.Substring(0, key.Length - 2) + ".", StringComparison.Ordinal) >= 0) return true;
            }
            return false;
        }

        // The settings the hiding script runs with, as JSON: the generic rules, and the per-site rules for these sites
        // (hosts; their subdomains and parent domains included) only. Selectors are JSON strings, so no rule's text can
        // leave its string.
        public string CosmeticJson(string[] bases, string[] allowHosts, int generation)
        {
            StringBuilder sb = new StringBuilder(64 * 1024);
            sb.Append("{\"v\":1,\"gen\":").Append(generation.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"allow\":"); JsonList(sb, allowHosts);
            sb.Append(",\"cls\":"); JsonList(sb, genClasses);
            sb.Append(",\"ids\":"); JsonList(sb, genIds);
            sb.Append(",\"gen2\":"); JsonList(sb, genOther);
            sb.Append(",\"by\":{");
            bool first = true;
            foreach (KeyValuePair<string, List<string>> kv in hideBy)
            {
                if (!Relevant(kv.Key, bases)) continue;
                if (!first) sb.Append(','); first = false;
                JsonString(sb, kv.Key); sb.Append(':'); JsonList(sb, kv.Value);
            }
            sb.Append("},\"not\":{");
            first = true;
            foreach (KeyValuePair<string, HashSet<string>> kv in notBy)
            {
                if (!Relevant(kv.Key, bases)) continue;
                if (!first) sb.Append(','); first = false;
                JsonString(sb, kv.Key); sb.Append(':'); JsonList(sb, kv.Value);
            }
            sb.Append("},\"noGen\":"); JsonList(sb, noGenericHide);
            sb.Append(",\"noAll\":");
            List<string> none = new List<string>(noHide); none.AddRange(docAllow);
            JsonList(sb, none);
            sb.Append('}');
            return sb.ToString();
        }

        static void JsonList(StringBuilder sb, IEnumerable<string> items)
        {
            sb.Append('[');
            bool first = true;
            if (items != null) foreach (string s in items) { if (s == null) continue; if (!first) sb.Append(','); first = false; JsonString(sb, s); }
            sb.Append(']');
        }

        public static void JsonString(StringBuilder sb, string s)
        {
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '<': sb.Append("\\u003c"); break;
                    case '>': sb.Append("\\u003e"); break;
                    default:
                        if (c < ' ' || c == (char)0x2028 || c == (char)0x2029 || c > '~') sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }

        public int GenericHideCount { get { return genClasses.Count + genIds.Count + genOther.Count; } }
        public int SiteHideCount { get { int n = 0; foreach (List<string> l in hideBy.Values) n += l.Count; return n; } }

        // Matcher speed, for the tests and the report: the addresses checked rounds times; returns the ticks taken
        // (Stopwatch.Frequency a second) and the number blocked in one round.
        public long Benchmark(string[] urls, string pageHost, int type, int rounds, out int blocked)
        {
            blocked = 0;
            for (int i = 0; i < urls.Length; i++) if (Match(urls[i], pageHost, type) != null) blocked++;
            long t0 = Stopwatch.GetTimestamp();
            for (int r = 0; r < rounds; r++) for (int i = 0; i < urls.Length; i++) Match(urls[i], pageHost, type);
            return Stopwatch.GetTimestamp() - t0;
        }

        // A WebView2 request kind (CoreWebView2WebResourceContext's number) as a filter kind.
        public static int TypeOfContext(int context)
        {
            switch (context)
            {
                case 1: return TFrame;      // Document: only frames get here (the page itself is let through before)
                case 2: return TStyle;
                case 3: return TImage;
                case 4: return TMedia;
                case 5: return TFont;
                case 6: return TScript;
                case 7: case 8: case 10: return TXhr;   // XmlHttpRequest, Fetch, EventSource
                case 9: return TMedia;      // TextTrack
                case 11: return TSocket;
                case 14: case 15: return TPing;   // Ping, CspViolationReport
                default: return TOther;     // Manifest, SignedExchange, Other (and plug-ins' requests)
            }
        }
    }

    // The filter in use and the player's switches, for every web view of the site browser in this process (Iris's view
    // inside Pantheon's window and the pop-out window). Set by the helper; read by the views' handlers on their threads.
    public sealed class AdGuard
    {
        public static readonly AdGuard Shared = new AdGuard();

        volatile AdFilter filter;
        volatile bool on = true;
        volatile string[] allow = new string[0];     // hosts where the player allows ads (their subdomains too)
        volatile string[] sites = new string[0];     // the listed sites' hosts: never blocked as a whole host
        int generation = 1, allowVersion;
        long requests, blocked, ticks, pages;
        readonly object scriptLock = new object();
        string script; int scriptGen = -1;
        public volatile string Template = "";        // the hiding script with /*IRIS-CFG*/null where its settings go

        public AdFilter Filter { get { return filter; } set { filter = value; Interlocked.Increment(ref generation); } }
        public bool On { get { return on; } set { if (on != value) { on = value; Interlocked.Increment(ref generation); } } }
        public int Generation { get { return Thread.VolatileRead(ref generation); } }
        public int AllowVersion { get { return Thread.VolatileRead(ref allowVersion); } }
        public long Requests { get { return Interlocked.Read(ref requests); } }
        public long Blocked { get { return Interlocked.Read(ref blocked); } }
        public long Pages { get { return Interlocked.Read(ref pages); } }
        // The time the request handler took, all requests together, in microseconds.
        public double Microseconds { get { return Interlocked.Read(ref ticks) * 1e6 / Stopwatch.Frequency; } }

        public string[] AllowedSites { get { return (string[])allow.Clone(); } }
        public void SetAllowed(string[] hosts)
        {
            List<string> l = new List<string>();
            foreach (string h in hosts ?? new string[0]) { string x = CleanHost(h); if (x != null && !l.Contains(x)) l.Add(x); }
            allow = l.ToArray();
            Interlocked.Increment(ref generation);
        }
        // The player's "Allow ads on this site": true when it changed.
        public bool Allow(string host, bool yes)
        {
            string h = CleanHost(host);
            if (h == null) return false;
            List<string> l = new List<string>(allow);
            bool changed = yes ? !l.Contains(h) : l.Remove(h);
            if (!changed) return false;
            if (yes) l.Add(h);
            allow = l.ToArray();
            Interlocked.Increment(ref allowVersion);
            Interlocked.Increment(ref generation);
            return true;
        }
        public void SetSites(string[] hosts)
        {
            List<string> l = new List<string>();
            foreach (string h in hosts ?? new string[0]) { string x = CleanHost(h); if (x != null) l.Add(x); }
            sites = l.ToArray();
            Interlocked.Increment(ref generation);
        }

        public static string CleanHost(string h)
        {
            if (string.IsNullOrEmpty(h)) return null;
            h = h.Trim().ToLowerInvariant().TrimEnd('.');
            if (h.StartsWith("www.")) h = h.Substring(4);
            if (h.Length > 253 || !Regex.IsMatch(h, "^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", RegexOptions.CultureInvariant)) return null;
            return h;
        }

        static bool Under(string host, string[] list)
        {
            if (string.IsNullOrEmpty(host)) return false;
            foreach (string a in list) if (host == a || (host.Length > a.Length && host.EndsWith("." + a, StringComparison.Ordinal))) return true;
            return false;
        }

        public bool AdsAllowedOn(string pageHost) { return Under((pageHost ?? "").ToLowerInvariant(), allow); }
        public bool IsListedHost(string host) { return Under((host ?? "").ToLowerInvariant(), sites); }

        // Whether this page's requests are checked at all: blocking on, a filter read, the site not let alone.
        public bool Checks(string pageHost)
        {
            AdFilter f = filter;
            if (!on || f == null) return false;
            if (AdsAllowedOn(pageHost)) return false;
            return !f.PageAllowed((pageHost ?? "").ToLowerInvariant());
        }

        // The rule blocking a request, a navigation or a pop-up (type: AdFilter.T*), or null. A listed site's own host is
        // never blocked by a rule naming only a host (a wrong list must not take the player's own sites away).
        public AdRule Check(string url, string pageHost, int type)
        {
            if (!Checks(pageHost)) return null;
            AdFilter f = filter;
            AdRule r = f == null ? null : f.Match(url, pageHost, type);
            if (r == null) return null;
            if (r.HostOnly || type == AdFilter.TDocument || type == AdFilter.TPopup)
            {
                string lower = url.ToLowerInvariant();
                int hs, he;
                if (AdFilter.HostOf(lower, out hs, out he) && IsListedHost(lower.Substring(hs, he - hs))) return null;
            }
            return r;
        }

        internal void Count(long t, bool wasBlocked)
        {
            Interlocked.Increment(ref requests);
            Interlocked.Add(ref ticks, t);
            if (wasBlocked) Interlocked.Increment(ref blocked);
        }
        internal void CountPage() { Interlocked.Increment(ref pages); }
        public void CountBlocked() { Interlocked.Increment(ref blocked); }

        // The hiding script with its settings, made again only when something it holds changed.
        public string CosmeticScript()
        {
            lock (scriptLock)
            {
                int g = Generation;
                if (script != null && scriptGen == g) return script;
                AdFilter f = filter;
                string cfg = (!on || f == null) ? "null" : f.CosmeticJson(sites, allow, g);
                string t = Template ?? "";
                script = t.Replace("/*IRIS-CFG*/null", cfg);
                scriptGen = g;
                return script;
            }
        }

        // Hooks a web view (a CoreWebView2) up: every request it makes is asked about. env: its CoreWebView2Environment.
        public AdView Attach(object core, object env)
        {
            AdView v = new AdView(this, core, env);
            v.Hook();
            return v;
        }
    }

    // One web view's blocking: the page it shows, what was blocked on it, and the request handler.
    public sealed class AdView
    {
        readonly AdGuard guard;
        readonly object core, env;
        volatile string pageUrl = "", pageHost = "";
        int pageBlocked;
        readonly List<string> collapse = new List<string>();
        readonly object collapseLock = new object();

        static PropertyInfo pRequest, pUri, pContext, pResponse;
        static MethodInfo mResponse;
        static readonly object reflectLock = new object();

        internal AdView(AdGuard g, object c, object e) { guard = g; core = c; env = e; }

        public int PageBlocked { get { return Thread.VolatileRead(ref pageBlocked); } }
        public string PageHost { get { return pageHost; } }

        internal void Hook()
        {
            Type t = core.GetType();
            EventInfo ev = t.GetEvent("WebResourceRequested");
            if (ev == null) throw new InvalidOperationException("this WebView2 has no WebResourceRequested");
            Type args = ev.EventHandlerType.GetGenericArguments()[0];
            lock (reflectLock)
            {
                if (pRequest == null)
                {
                    pRequest = args.GetProperty("Request");
                    pUri = pRequest.PropertyType.GetProperty("Uri");
                    pContext = args.GetProperty("ResourceContext");
                    pResponse = args.GetProperty("Response");
                    mResponse = env.GetType().GetMethod("CreateWebResourceResponse", new Type[] { typeof(System.IO.Stream), typeof(int), typeof(string), typeof(string) });
                }
            }
            // Every address, every kind of request, from the page, its frames and its workers.
            Assembly asm = t.Assembly;
            Type ctxType = asm.GetType("Microsoft.Web.WebView2.Core.CoreWebView2WebResourceContext");
            Type kindsType = asm.GetType("Microsoft.Web.WebView2.Core.CoreWebView2WebResourceRequestSourceKinds");
            object all = Enum.Parse(ctxType, "All");
            MethodInfo add3 = kindsType == null ? null : t.GetMethod("AddWebResourceRequestedFilter", new Type[] { typeof(string), ctxType, kindsType });
            if (add3 != null) add3.Invoke(core, new object[] { "*", all, Enum.Parse(kindsType, "All") });
            else t.GetMethod("AddWebResourceRequestedFilter", new Type[] { typeof(string), ctxType }).Invoke(core, new object[] { "*", all });
            MethodInfo handler = typeof(AdView).GetMethod("OnRequest");
            ev.AddEventHandler(core, Delegate.CreateDelegate(ev.EventHandlerType, this, handler));
        }

        static string HostOfUrl(string u)
        {
            string lower = (u ?? "").ToLowerInvariant();
            int hs, he;
            return AdFilter.HostOf(lower, out hs, out he) ? lower.Substring(hs, he - hs) : "";
        }

        static string NoFragment(string u)
        {
            if (u == null) return "";
            int h = u.IndexOf('#');
            return h >= 0 ? u.Substring(0, h) : u;
        }

        // A new page in the view's main frame (the navigation was allowed): its count starts again.
        public void BeginPage(string url)
        {
            pageUrl = NoFragment(url);
            string lower = (url ?? "").ToLowerInvariant();
            int hs, he;
            pageHost = AdFilter.HostOf(lower, out hs, out he) ? lower.Substring(hs, he - hs) : "";
            Interlocked.Exchange(ref pageBlocked, 0);
            lock (collapseLock) collapse.Clear();
            guard.CountPage();
        }

        // A navigation of the page, a frame or a pop-up to an ad or tracker: the rule's text (counted), or null.
        public string CheckNavigation(string url, int type)
        {
            try
            {
                AdRule r = guard.Check(url, pageHost, type);
                if (r == null) return null;
                Interlocked.Increment(ref pageBlocked);
                guard.CountBlocked();
                return r.Text;
            }
            catch { return null; }
        }

        // Addresses of pictures, media and frames blocked since the last call: the page folds their empty boxes away.
        public string[] TakeCollapse()
        {
            lock (collapseLock) { string[] a = collapse.ToArray(); collapse.Clear(); return a; }
        }

        // WebView2's WebResourceRequested, on the view's UI thread. Never throws: a fault lets the request through.
        public void OnRequest(object sender, object e)
        {
            long t0 = Stopwatch.GetTimestamp();
            bool hit = false;
            try
            {
                string host = pageHost;
                if (!guard.Checks(host)) return;
                object req = pRequest.GetValue(e, null);
                string uri = (string)pUri.GetValue(req, null);
                int ctx = Convert.ToInt32(pContext.GetValue(e, null), CultureInfo.InvariantCulture);
                if (ctx == 1 && NoFragment(uri) == pageUrl) return;   // the page itself (its own navigation decides)
                if (ctx == 1 && guard.IsListedHost(HostOfUrl(uri))) return;   // a listed site's own page, in a frame too
                int type = AdFilter.TypeOfContext(ctx);
                AdRule r = guard.Check(uri, host, type);
                if (r == null) return;
                hit = true;
                object resp = ctx == 1
                    ? mResponse.Invoke(env, new object[] { null, 403, "Blocked", "Content-Type: text/plain" })
                    : mResponse.Invoke(env, new object[] { null, 204, "No Content", "" });
                pResponse.SetValue(e, resp, null);
                Interlocked.Increment(ref pageBlocked);
                if (type == AdFilter.TImage || type == AdFilter.TMedia || type == AdFilter.TFrame)
                    lock (collapseLock) { if (collapse.Count < 100 && uri.Length <= 2048) collapse.Add(uri); }
            }
            catch { }
            finally { guard.Count(Stopwatch.GetTimestamp() - t0, hit); }
        }
    }
}
