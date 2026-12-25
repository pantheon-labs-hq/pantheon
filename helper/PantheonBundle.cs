// Pantheon script bundles from bytes, compiled at run time by the helper (Add-Type, helper/Pantheon.Helper.psm1, with
// PantheonClock.cs in the same compile at start). (2026-12-23, bundle memory) The PowerShell build of a bundle
// (Build-PantheonStaticBundleText) turned every file into a UTF-16 string, copied it to drop a BOM or CRs, split it
// into lines to count them, and copied the whole bundle once more before its bytes: tens of MB on the large object
// heap, which the collector leaves and does not give back. This makes the same bytes without any of that: each file
// is read in 64 KB pieces (one buffer for the bundle, under the large object limit), its leading BOMs dropped and each CR before an LF dropped
// (what TrimStart and Replace("\r\n", "\n") did), its lines counted as LF bytes (UTF-8 never has 0x0A or 0x0D inside
// a character), and written into one array of the exact size, found by a first pass that writes nothing. The source
// map is written as bytes the same way. Each pass checks the text is UTF-8 (a file rewritten between them is caught). The only large objects made are the two arrays the helper keeps.
// A file this cannot copy as it is (not valid UTF-8, a UTF-16 or UTF-32 mark, a last character that is not plain, a
// path that would need escaping) makes Build return null, and the helper builds that bundle the old way.
// No using directives: this file is compiled after PantheonClock.cs in one source.
namespace Pantheon
{
    public static class BundleBuilder
    {
        sealed class Sink
        {
            public byte[] Buf; public int Pos; public bool Over;
            public void Put(byte b) { if (Buf != null) { if (Pos >= Buf.Length) { Over = true; return; } Buf[Pos] = b; } Pos++; }
            public void Ascii(string s) { for (int i = 0; i < s.Length; i++) Put((byte)s[i]); }
            public void Int(int n) { Ascii(n.ToString(System.Globalization.CultureInfo.InvariantCulture)); }
        }

        static bool PlainPath(string s)
        {
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '/' || c == '.' || c == '_' || c == '-';
                if (!ok) return false;
            }
            return true;
        }

        // One file into the sink as the PowerShell build had it, then ";\n". Its lines (LF count, the last LF added
        // if missing) go to lines. false: this file cannot be copied as it is.
        static bool File(string path, Sink sink, bool check, byte[] chunk, char[] chars, out int lines)
        {
            lines = 0;
            System.Text.Decoder dec = check ? new System.Text.UTF8Encoding(false, true).GetDecoder() : null;
            int last = -1; bool cr = false; bool lead = true; bool first = true;
            using (System.IO.FileStream fs = new System.IO.FileStream(path, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.Read, 4096))
            {
                int n;
                while ((n = fs.Read(chunk, 0, chunk.Length)) > 0)
                {
                    int off = 0;
                    if (first)
                    {
                        first = false;
                        if (n >= 2 && ((chunk[0] == 0xFF && chunk[1] == 0xFE) || (chunk[0] == 0xFE && chunk[1] == 0xFF))) return false;
                        if (n >= 4 && chunk[0] == 0 && chunk[1] == 0 && chunk[2] == 0xFE && chunk[3] == 0xFF) return false;
                        if (n < 4 && fs.Length >= 4) return false;   // (a short first read: not met with files)
                    }
                    if (lead)
                    {
                        while (n - off >= 3 && chunk[off] == 0xEF && chunk[off + 1] == 0xBB && chunk[off + 2] == 0xBF) off += 3;
                        if (n - off < 3 && n - off > 0 && chunk[off] == 0xEF && fs.Position < fs.Length) return false;   // a mark cut by the piece
                        if (off < n) lead = false;
                    }
                    if (check)
                    {
                        int at = off, left = n - off;
                        try
                        {
                            while (left > 0)
                            {
                                int bu, cu; bool done;
                                dec.Convert(chunk, at, left, chars, 0, chars.Length, false, out bu, out cu, out done);
                                at += bu; left -= bu;
                            }
                        }
                        catch (System.Text.DecoderFallbackException) { return false; }
                    }
                    for (int i = off; i < n; i++)
                    {
                        byte b = chunk[i];
                        if (cr)
                        {
                            cr = false;
                            if (b == 10) { sink.Put(10); last = 10; lines++; continue; }
                            sink.Put(13); last = 13;
                        }
                        if (b == 13) { cr = true; continue; }
                        sink.Put(b); last = b;
                        if (b == 10) lines++;
                    }
                }
            }
            if (check)
            {
                try { int bu, cu; bool done; dec.Convert(new byte[0], 0, 0, chars, 0, chars.Length, true, out bu, out cu, out done); }
                catch (System.Text.DecoderFallbackException) { return false; }
            }
            if (cr) { sink.Put(13); last = 13; }
            if (last != 10)
            {
                // EndsWith("\n") in PowerShell compares by culture, which passes over some characters (a NUL, a soft
                // hyphen): a file whose last character is not plain printable ASCII is left to the old build.
                if (last != -1 && (last < 0x20 || last >= 0x7F)) return false;
                sink.Put(10); lines++;
            }
            sink.Put((byte)';'); sink.Put(10);
            return true;
        }

        static void Map(Sink sink, string file, string[] sources, int[] lines)
        {
            sink.Ascii("{\"version\":3,\"file\":\""); sink.Ascii(file); sink.Ascii("\",\"sections\":[");
            int line = 0;
            for (int f = 0; f < sources.Length; f++)
            {
                if (f > 0) sink.Put((byte)',');
                sink.Ascii("{\"offset\":{\"line\":"); sink.Int(line); sink.Ascii(",\"column\":0},\"map\":{\"version\":3,\"sources\":[\"");
                sink.Ascii(sources[f]); sink.Ascii("\"],\"names\":[],\"mappings\":\"AAAA");
                for (int i = 1; i < lines[f]; i++) sink.Ascii(";AACA");
                sink.Ascii("\"}}");
                line += lines[f] + 1;
            }
            sink.Ascii("]}");
        }

        // paths: the files, in order; sources: their names in the map ("/js/<file>"); file: the bundle's name in the
        // map; tail: the last line ("//# sourceMappingURL=...\n", ASCII). { js, map }, or null for the old build.
        public static byte[][] Build(string[] paths, string[] sources, string file, string tail)
        {
            if (paths == null || sources == null || paths.Length != sources.Length || paths.Length == 0) return null;
            if (!PlainPath(file)) return null;
            for (int i = 0; i < sources.Length; i++) if (!PlainPath(sources[i])) return null;
            for (int i = 0; i < tail.Length; i++) if (tail[i] > 0x7E && tail[i] != '\n') return null;
            int[] lines = new int[paths.Length];
            byte[] chunk = new byte[65536]; char[] chars = new char[16384];   // one of each for the whole bundle
            Sink count = new Sink();
            for (int i = 0; i < paths.Length; i++) if (!File(paths[i], count, true, chunk, chars, out lines[i])) return null;
            count.Ascii(tail);
            Sink mapCount = new Sink(); Map(mapCount, file, sources, lines);
            Sink js = new Sink(); js.Buf = new byte[count.Pos];
            for (int i = 0; i < paths.Length; i++)
            {
                int again;
                if (!File(paths[i], js, true, chunk, chars, out again) || again != lines[i]) return null;   // (changed between the passes)
            }
            js.Ascii(tail);
            if (js.Over || js.Pos != js.Buf.Length) return null;
            Sink map = new Sink(); map.Buf = new byte[mapCount.Pos]; Map(map, file, sources, lines);
            if (map.Over || map.Pos != map.Buf.Length) return null;
            return new byte[][] { js.Buf, map.Buf };
        }
    }
}
