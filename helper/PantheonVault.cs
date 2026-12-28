// Pantheon: which symbols a Spy vault's code on Fornax shows (2026-12-27), compiled at run time (Add-Type).
// The owner: "The symbols terminals in the fornax spy vault are always displayed in the same order, 1 through 5 left to
// right. I want the overlay to number below the symbols that are captured in the detected screenshot."
//
// What it reads: the row of three symbols that Joker.Find (PantheonVision.cs) found in a picture of the game's own window.
// It sends nothing, keeps nothing and never touches the game.
//
// The five symbols by their terminal's place: 1 moon, 2 hook, 3 cross in a ring, 4 star, 5 flower. How one is told: a small
// picture of each (Pictures: 16 x 20, red, green, blue; the mean of the real ones in the owner's pictures of 2026-12-27) is laid
// over the row at many places, sizes and turns and held against it (their correlation, each colour's own mean taken off, so
// a tint or the light says little). The one that fits best is told only if it fits well (MinFit) and clearly better than
// the next (MinLead). Otherwise its number is 0, not known: a wrong terminal sets off the vault's alarm.
// Measured 2026-12-27 on the four real codes there are (12 symbols): all right; with each vault's own pictures left out of the
// taught ones 11 right and one star not told. Of 720 symbols in changed copies of them (turned, small, blurred, tinted, noisy) 685
// right, 35 not told, none wrong. In 127 pieces of the game's picture without a code: nothing told.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public static class VaultCode
    {
        // How well a symbol must fit, and how far ahead of the next best one it must be, to be told.
        public static double MinFit = 0.66, MinLead = 0.17, GuessLead = 0.07;
        const int TW = 16, TH = 20, Pw = 24;
        // Where a symbol is held against the picture: its middle, its size, how far it is turned (radians), and how far its foot
        // stands to the right of its head, in heights (Lean: a sign seen from the side).
        internal class Pose {
            public double X, Y, W, H, Turn, Lean, Fit;
            public Pose With(double x, double y, double w, double h, double t) { return new Pose { X = x, Y = y, W = w, H = h, Turn = t, Lean = Lean }; }
            public Pose Leaning(double lean) { var p = With(X, Y, W, H, Turn); p.Lean = lean; return p; }
        }
        internal class Mask { public int[] Cells; public float[][] Shapes; }
        // The taught pictures' size, and the width a frame of the row is brought to before it is read.
        internal static readonly object gate = new object();
        static byte[][] taught; internal static Mask rough, whole, inner;
        public static readonly string[] Pictures = {
            "R4eVMkRMW1lbJjxCUIuUHCw0ISstHysxKjlCOk1SM05RVpCYOFxmUFhaRk1NRGZqQWx4Kjc8VUhNHictIS05JjREKTZDSlRjVWJ5TFhpLDlENUZRLj9FQkxNTU9PP1dYOmRxKDk+OUZFKDU+S1huWWR/TltyQ1BkLztKMT1LQExTMkBMOUtYOVBYNkZKTHR7M15sHy40JzY5eoKHnaOtpazAgoylcn+aZHCIQE1eMj5PPUlVQE5dPU9bOk1YVZObO217Hiw0ITA3Ultgi46QhoyYlJqvnJ+yg4yiaXWNR1NjOEZaRE9aRlZkRFdoaqivOm98HywwHy81Hiw0IjA5b3N4Z26CZnCMf4Oai5GlYG2ERlNlPEtdTltpUmBrcKqrQHqHICsuHCw0GyozIS82LDo+eH+FdoGXWmOCcHWPho2jaHSPQE1jP0xaNEFJbqKjQXqEHi41GiozHCs0HSs0JDM6MkBHkJajZ3GPXmeFfoKacXuWTllwQVFmKDdBYJaaQnaBGCgzGSkzGyo0Gyo0Gyo0HCs0dH2Ii5SsY2+LYGyGk5muTVpxM0BPIjE6YZWZOGl2GCgxGSgyGikzGSkzHCo0Hiw0TlpmpKq9anWPXWuGnqG1SlZnN0JQHiw3TICMOGx6GScvGCcwGSgxFyUwGSgxHiwzR1RmnJ+yYGmHWWWBqq6/SVdoNUdTJTU+VoWPM15tGCUtGCYvGScwGygwGigwHCkxUF1xk5WqXWWEbXiRn6WxVGN4TVxoJjQ8ToGPRHR9FiIqHCkwHiwyGCUuHCgwLjtFVGB3goWcYmmIrLC+Xmh6SVNmOkZWHys1TYmXQHF5GyUrGictHyouHCkvIy86N0RYeX6XbnKQqq6/hoeSP0liP0hcNkFWJzNDUZGdOWdxGyUpGSQrGiUtJzM/RlJmf4WdoaW6vL/Knp6oQktkQkphLTdIN0NWNkFVWZikNGBqEx4lFSAoVV1tmJ60ur3OubvLqai0iomYVVlqPkZbKzZIMTxQMjtOKDNDV4+YLlhjGSQtGSQvUVltaW6EbXGJdHeNSlFoQERXRUdUMjhDLTZJNj5RJS89KDNBSYGMJUhWLDZHIiw2ISo3Ji48NDxPMDZGPkdeO0FSRklYOjtGMDdGHygzKTJDMTxQMGZ6M1RfJDI8GSUtGCIrGCErGyIqFSEpOFRmNkleNDxHLzU7NT5IJTVAHjNAHjM+PXmJTY6fO3eIOXSFOXGDM15tFiEqIThCPFpmEiczICcvPFxqTHqISXqHP36NQHyMT5Oh",
            "Pmp0Lz5FPkJHOk5SSGZtRFxiPk1QPkxQO0pOPEpOPlplNmR4JEBOMjQ+MDI6JERSNFpqLDxJRlxoWnWETGt8R2V4TGp6TGl4SWZ1RmJyK0NcIjVQKDBGFBouFBwqJk1gKEBYRGZ6nMfPrNThrNbjqtzmq+Dnpt7kqN7kpNvimNTfl87azOLmgZWkFiY6NF5wNmOCJDdYstLZ1/DwsOTondbjlMrebqrMUIa0d6TIfrDMeKzKqODmmb7GITpPLlpwPnWLISZEJUBeaICYcIyibIqicJCnYoShksbWytjhq77KorjEj6KyXXaNGiQ4OXSIP3aIHyQ8HCI4NDZYMjpcKCpLKipMLixRXYKYpcrVZJa4VpGoMEBfJjJOGik+RIaYP3iGQD5PJSg6LipFOjJOQjhYMjBQMCtMUnqOcK3BcKzMg6++LDlZHSg+HzpOSIqeOm98MTFEMCtCMjBONjJPODBMMjJSITJWbaCyZ5yygL/YgqSzMDxWDhooESQyRoaZN2l2Ni1BNi1EMi5JMC5ONDNTLDFaOVZ0fLrJZpyyi7/UYHqOKS5EERwmGDNAP4SWNV1sLCg6PzJKMjBHNDJULDJcIDBbZpq8cKa3dKvKfqizTmh6ICY4EhsiGTE8QoKURXB8ICY1MTBKKC5MJC5XIDBiW3qcf7jOcqO6caTAc4qWJzpPFyItEhofGjRARHqKOnCCKUZYLjJMHihIMjpaZ4isebDKfLDFiMLUbIuXM01gOTVPGyk2ExwgGjA4PHWIPnaKRG6EPltvY2qAjpy2jrzOg7bMmNLcZoyeUmx+JCw/HzBCGzA8Eh0kGDI8SI6cRYGVXmaEtt7ilL7QlLTMlMfWjMLTgpyobH+QHio8GB4oGCAoFB4iDhQWIEJPQISWSoaaVFx8tuLmms7gjs/ab6W6fJCganWCJio6HSIqFBkeFRocExgaERYYHDpGPn6ORIGUTlh4tuDmgsjaiKq6bn6XSlBsQzpIJiQqGhwfGBwdGBsbFhoZFhoZIkVQQIKUM2uBQkdgxejql9LabYeWPjtUMjZILi04JiIkHh4gGhwcFhkZGR0aGRwbGCUsNnOEKVx7FCAsRl1mR1xjLDI+UEFaSEJaQTxUTkBWSDpOQDRIMjJDITtCLEZXIDRGL2FxJlNmGDVCGigwJCwzJC42ISo0NEpUNk5XIigwLDM8KCw2OENXGDZEGj5QGTRDLFdoXJCZRYaSRnyIQXiGRGdyGCo1VnF0XXmCFyguM1NWMk5ZQniKNnCANnCCQ3KCQHyS",
            "UZyqK1JdWmx1NVtpQnuIHTtJJDpCND9EQklOKD1EMlVgVY6ZQXJ/TGlyZHqCVY6bQoOSGjU/QEpTHzpHHzxGJURNLUpSN0lPSFVaLUlQMVNbL05UK0RJO01RVF9mSHyKPnmJGzI+IDpLHTtJI0JMIkFMKUdQMExVOVRbLkxUL09XLUxUJjxELEROM1ZiSYKTMGZ7HjtII0JNJUVPJkhVMVpnPGVxRnJ6PmlxNFhgMVRdLExVLk9XK0dRM11qQ4WZPHyPNWBqKk9aKEpXOltqXIqThLO4jLm6iLS0cZuZOF1lLExVKkhSMVlkMWFvT5anTpOhNWBpJ0pWMVRhO11sn8rKtdnYksLElsTFmby5Y4aHHjtKHz5LJUlXPG97WaGxTIyZO2txMlhjNllpcJ+koszMl729xN3budbVnsfIgqioP15lHjxMKVFfQHJ8W5+tT5CfSnmBZI6Wgq+0h7m8aaKolbazVn+Jfaqyg7S4b6ethKioXoWJN1tmQHN9WqGwV5mnUX2Gl8PFtNjWgrS2jbi3rcW/JkpYV4OQt9bUhri7dKaqnb27XomNOmp1UpurU5OjZZSbjbzAudXPjauqYH2COFhjGjdHHjtKR2t2fJ6noL/BkrSzXoyQRnR8UpioXJqnXYePlsLFyePfncC/XoeNLVNfGzlJLE5dSXSBcJujoL+/pMPBXouPOWVwV5ejVZWjTnmBd6ConMfGe7Czo8fImLOyLVNhUH2KsdLSnsXHdZ6imL28QWdvOmx5TI+hSoqZN2JoK0hUU3eDh7W5cKitlbi4YYqTdqSrjLi6YpOYeZyeK0xYGzlHO215UZqqRYubKVBXHDpGJ0JPTHF/m8TGt9fWutrYudjXkLSydZeYGTRCGTVCI0dTRXR8WKCuPIGRH0JMGDZBIDxHMlBdXoyWiba5iLO1iq6ubJaWHz5JGDI+GzdDID9LNWVvWKKxOHyNKlBXHDdBGjQ/HztHMlplQGl0UXd9QmdvMlpiHTxGGDM/GzhCH0BKM2JuWKCvMnCBGDI6GDE7GjI9HzdBIDlDJDpEK0BLKEJMHjtGGzlDGDM8GTQ9Fy86IUZSTZSlKWBzGC02EyEsGSo1IDdAHDE6HDM9IzY/JjhCHDE8HDlCGzQ+FicxHjA6J0JNN3iNP32LHDlDHThBIjtEHzhBHzQ+KEtWFikyJTpEITpEGzdBHDpEHztFJ0FJJDxGSI+iXam2RoubSYycR4aVUI2bHDNBLkVTHSs4ICIuHik2JENWSIqaQoOUT4+dU5elWaa1",
            "WpKoKj5cZmB+KkJgMlV2HzBMPVRmLkFZIC5MJzJBIjRKPG+QJ0pnTlJwUU5WOl9rToKoIDBeHC9JHCpXHi5lNkp2TG6kNleGK0ZyGyhaHStiHitjHChRJDhmIi9IOGNwLFeAHzZ9HTJuICxUHCZQHi1kRGqkNWGyPmeeHShUHihSGiZYHTByHjBsIz5/OHOTKlmEGCliFiZiFyZeFyI2GCVGPmKeRGy7THauHyxaGiQ4FiRMGCRGHTZ8IkKCPnWRNGiWGy5qFideFilwFiZgFyZQPmmqToDERnCwGCpoFyZPFiZeFyZaGCtiFyhcUoqeLluCFyppHDRmJEKMGzKKFip0RnC2XZjMRna2GjCCHDR3FiZeFylpFSVYGCdYVIieMFyAEyJEFilvNmCWPnO6HjqUVoTAV5rMUorIKk6cLFKeJEWIHjZvFiZWFB89VpClMl6EFCNLFideHDOQaarQaqnQW5bKbrbWdLfUTIHCNmKyPmyiGi9oFCVYEx86VpCiLlqMHjeCJEJ/K0qTVHy6esTaccLaYrXWesfcaqrSVIa/HzqWGS18FCZaEiFKU5WqR4CqV4a5dKzSc7DTYqzSbr7ZWrHUUq3SUq3SaLrXjNLgd7bVVInAK0+QIkaMVZ62LVOILU+aSHS4VIC8c7fUZrvYVLDUUq/SWrTURoq8Soa4VIvBVoO8T3ikOmqkRXSNMFiBFCJTGCluIDyQWIjAZKbQc8TbYLbWXqvQZqjRSHe0HjiGGi1sGyxvFiJUV5euLlRyFiJKHjVpOGSiQHK6U4jCaKbQWaLLV5TFS4LAYJjBLlSYEyJXEyBAEhs2TpOqM2CIFCFQEiBWIkCaN2CuIj6UVojGUZDKT4bCJEObJkmfM1qMGjRxEh9OEBgwUZGoLluUFiJaFSZuFSdvHjSJGSp7Sne6UobGRnCuHjaGHDKHHjqLFCRkGCxyEh5MToyoMl6GFCBRER5MFiVqICVWGiRTRGquSHTAQGinHixiFyJGFydqGyhdGjFgGixhSomlNmqgFCRoER5PHB9JJiM3GiBHRWaePFqzSGidGSRSFhsoGCA+FSJcHCxkGi5uQHyeKFWeGS58GChzIClpHiZkHiZmL1CRJ0KNP1yTIipmFCBcFCJiFiRgHDKGHDB4LlyEMVl/GiJNIyRKJCREHh88ISpFQmR9FhwwKDJXJCRBGR4/EBpAFB5KGSRWGR49PG+QXZ6uSHeKQ3KFPmp8QmZ1PlhgZ3h6Jzg+HBwgHh4lKjY/OGZ2OGh2QG59RHiGWp2u",
            "hL7Dd5SdbICOXniCX32ENzQ4Hx4cLy8tNDEuLi0oRkZGUW10R2RuXXSETWp2bKGqeqquZ05aYD9PQjI0QDE1UDRCKCQmVD5QQDw3Sj48Tjc+QDM0WT5KWjlKSzE8aJ+qWH6IVDlEYkNRYURONDAySzlAMyotWkZKTkI8XEZPRjM6MiwwaEBWVThGVDhFUH+OVnuMVDtFZERSWj1MaVhlknaCOjI4kXiIVkZKamBrdFdgTDZFXD5OUjlDVDZHUIacZoyaXEBOWkRSooGVgGp34cTVyqa81KzFyqG6uJWowqmzZk1eUjtGTDVBeExnZJiocJamWzpLVD5KnoSQ1qvG2KrH1aLC1aTD2KrI1aDCwZiulnqAelhqPCw2g1JxgLS/b5anbklZemRsbmJnu5au0Jq+xISuw4WuxIWu0qDAsoagiW12PC04WDlMild4ebC+eqazY0xQWkROpoaW2arH1KPCxoawxIKuxYWwyIu0yqG5inB6hGhySzVDekdme7G+eJ6sVj5GQi00NiwunHiM1aTCzJO4xIOwypC4xo6yjmh8bVBcOCowPCgycUJec6m3cJKeQi0yMSosMCcqKCQmck5irYic6s/espCdjXB6WERNLiopOCovLSYrVDhIbZimU2p4LiEmIyIkHyAhICAgISAiJiIkqJKcemZnKSQmJiQjJCQiHh4gIiAkRDE8a4qUVX6OLCAkICAiHh4eHh4eIB4gIh8hhnSAWEhOIyEgISAfHR0eHx0eIiAiNCQscKa2VoSWKh4iIiAiHBwdHBwcHh0eJB8hfW54UkNKHBscHBoaHBscIB4eIB8gPCo0cKq8YoqcKB8kLCIoLiMqHRwdIx8eJR8edWhwUEBGHBoaGhkZGhoaHBsaIB4eQCw2cqq6XYWYIhoeIxwfIx4gHhocHhoaHxoab2BmRjY9HBoZGhgXGBgXGhgYHhscLiAlc52wUnuMIRkcJB0fHBocGhgXIBwaHhoZbE5WPCktHBoYGBgWGBgWGhgYJBweIBYYcpSoPmZ4HxgYOicwHhobHhoYJB0aJiAcZEdMUi4uHRkYIBocHBoZLiAoJRweHBUWZoaWNFdoHxcYQCk1JhscIhsYIBoXHBwaTDg/UDIuMyIeGBYUFhUUOiQwKhwhGhMSTXWITHiHJRgcMR8mMSAiJBoZJB0ZOkxOMzA2NCIhMCAcIxoYGhQULhwiPCMsJhoaUnqOSYCQRHWEVX6OVYCQXoSOJTI1ZnZ1QlRTGhYUKiAeMzAxWnSCUGR2UGJzPFZeYpqo"
        };

        // The pictures as numbers: a few cells for the first rough look, all of them, and those inside the frame (every symbol has the same frame).
        internal static void Ready() {
            if (taught != null) return;
            var t = new byte[Pictures.Length][]; for (int i = 0; i < t.Length; i++) t[i] = Convert.FromBase64String(Pictures[i]);
            var a = new List<int>(); var b = new List<int>(); var c = new List<int>();
            for (int y = 0; y < TH; y++) for (int x = 0; x < TW; x++) {
                int k = y * TW + x; b.Add(k);
                if (x % 2 == y % 2 && x > 0 && x < TW - 1) a.Add(k);
                if (x > 1 && x < TW - 2 && y > 1 && y < TH - 2) c.Add(k);
            }
            rough = Make(t, a); whole = Make(t, b); inner = Make(t, c); taught = t;
        }
        static Mask Make(byte[][] t, List<int> cells) {
            var m = new Mask { Cells = cells.ToArray(), Shapes = new float[t.Length][] };
            for (int s = 0; s < t.Length; s++) {
                var v = new float[cells.Count * 3]; for (int i = 0; i < cells.Count; i++) for (int k = 0; k < 3; k++) v[i * 3 + k] = t[s][cells[i] * 3 + k];
                Even(v); m.Shapes[s] = v;
            }
            return m;
        }
        // Each colour's mean taken off, then the whole brought to length 1: the light and its tint say nothing, the drawing does.
        internal static bool Even(float[] v) {
            int n = v.Length / 3; double q = 0;
            for (int k = 0; k < 3; k++) { double m = 0; for (int i = k; i < v.Length; i += 3) m += v[i]; m /= n; for (int i = k; i < v.Length; i += 3) { v[i] -= (float)m; q += v[i] * v[i]; } }
            if (q < n * 60) return false;
            q = Math.Sqrt(q); for (int i = 0; i < v.Length; i++) v[i] = (float)(v[i] / q);
            return true;
        }
        internal static bool Sample(byte[] px, int w, int h, Pose p, Mask m, float[] v) {
            double c = Math.Cos(p.Turn), s = Math.Sin(p.Turn);
            for (int i = 0; i < m.Cells.Length; i++) {
                double u = ((m.Cells[i] % TW + 0.5) / TW - 0.5) * p.W, q = ((m.Cells[i] / TW + 0.5) / TH - 0.5) * p.H;
                double x = p.X + u * c - q * s + p.Lean * q - 0.5, y = p.Y + u * s + q * c - 0.5;
                if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) { x = Math.Max(0, Math.Min(w - 1.001, x)); y = Math.Max(0, Math.Min(h - 1.001, y)); }
                int x0 = (int)x, y0 = (int)y, o = (y0 * w + x0) * 3, r = w * 3; double fx = x - x0, fy = y - y0;
                for (int k = 0; k < 3; k++) v[i * 3 + k] = (float)((px[o + k] * (1 - fx) + px[o + 3 + k] * fx) * (1 - fy) + (px[o + r + k] * (1 - fx) + px[o + r + 3 + k] * fx) * fy);
            }
            return Even(v);
        }
        internal static double Dot(float[] a, float[] b) { double s = 0; for (int i = 0; i < a.Length; i++) s += a[i] * b[i]; return s; }

        // Number: 1 to 5, or 0 when not sure. Guess: the best one when it fits well, also when it is not far enough ahead of the next
        // (GuessLead): worth something only when another picture says the same. X, Y: its middle, Width: its frame's, in the pixels of the picture given.
        public class Symbol { public int Number, Guess; public double Fit, Lead, X, Y, Width; }

        // A pose moved, stretched and turned a little at a time for as long as the symbol fits better.
        internal static Pose Settle(byte[] px, int w, int h, Pose p, int s, float[] v, double least, double most, bool lean)
        {
            double step = 1;
            for (int turn = 0; turn < 24 && step > 0.2; turn++) {
                Pose better = null; double d = step * p.W / 12;
                var near = new List<Pose> { p.With(p.X - d, p.Y, p.W, p.H, p.Turn), p.With(p.X + d, p.Y, p.W, p.H, p.Turn), p.With(p.X, p.Y - d, p.W, p.H, p.Turn), p.With(p.X, p.Y + d, p.W, p.H, p.Turn),
                    p.With(p.X, p.Y, p.W - d, p.H, p.Turn), p.With(p.X, p.Y, p.W + d, p.H, p.Turn), p.With(p.X, p.Y, p.W, p.H - d, p.Turn), p.With(p.X, p.Y, p.W, p.H + d, p.Turn), p.With(p.X, p.Y, p.W, p.H, p.Turn - 0.06 * step), p.With(p.X, p.Y, p.W, p.H, p.Turn + 0.06 * step) };
                if (lean) { near.Add(p.Leaning(p.Lean - 0.08 * step)); near.Add(p.Leaning(p.Lean + 0.08 * step)); }
                foreach (var q in near) {
                    if (q.W < least || q.H < least * 1.15 || q.W > most || q.H > most * 1.25 || Math.Abs(q.Turn) > (lean ? 0.9 : 0.6) || Math.Abs(q.Lean) > 0.9) continue;
                    if (Sample(px, w, h, q, whole, v)) { q.Fit = Dot(v, whole.Shapes[s]); if (q.Fit > (better ?? p).Fit) better = q; }
                }
                if (better == null) step /= 2; else p = better;
            }
            return p;
        }

        // The best symbol over all these poses: roughly for each pose, then each symbol's best pose moved until it fits best.
        static Symbol Look(byte[] px, int w, int h, IEnumerable<Pose> poses, out Pose pose) {
            pose = null; int n = Pictures.Length; var best = new Pose[n]; var v = new float[rough.Cells.Length * 3];
            foreach (var p in poses) {
                if (!Sample(px, w, h, p, rough, v)) continue;
                for (int s = 0; s < n; s++) { double f = Dot(v, rough.Shapes[s]); if (best[s] == null || f > best[s].Fit) { best[s] = p.With(p.X, p.Y, p.W, p.H, p.Turn); best[s].Fit = f; } }
            }
            var fits = new double[n]; int b = -1; var vw = new float[whole.Cells.Length * 3]; var vi = new float[inner.Cells.Length * 3];
            for (int s = 0; s < n; s++) {
                var p = best[s]; if (p == null) continue;
                p.Fit = Sample(px, w, h, p, whole, vw) ? Dot(vw, whole.Shapes[s]) : 0;
                p = Settle(px, w, h, p, s, vw, Pw * 0.6, Pw * 1.6, false);
                best[s] = p;
                fits[s] = Sample(px, w, h, p, inner, vi) ? Math.Min(p.Fit, Dot(vi, inner.Shapes[s])) : 0;
                if (b < 0 || fits[s] > fits[b]) b = s;
            }
            var r = new Symbol(); if (b < 0) return r;
            double next = 0; for (int s = 0; s < n; s++) if (s != b) next = Math.Max(next, fits[s]);
            r.Fit = fits[b]; r.Lead = fits[b] - next; r.X = best[b].X; r.Y = best[b].Y; r.Width = best[b].W; pose = best[b];
            if (r.Fit >= MinFit && r.Lead >= GuessLead) r.Guess = b + 1;
            if (r.Fit >= MinFit && r.Lead >= MinLead) r.Number = b + 1;
            return r;
        }
        static IEnumerable<Pose> Around(double x, double y, double dx, double dy, double[] sizes, double[] tall, double turn, double turns, double step) {
            foreach (double pw in sizes) foreach (double t in tall)
                for (double a = turn - turns; a <= turn + turns + 1e-6; a += step)
                    for (double yy = y - dy; yy <= y + dy + 1e-6; yy += 2.5) for (double xx = x - dx; xx <= x + dx + 1e-6; xx += 2.5)
                        yield return new Pose { X = xx, Y = yy, W = pw, H = pw * t, Turn = a };
        }

        // The three symbols of a row cut out by Joker.Find: r, g, b bytes of w x h. X, Y, Width: in that picture's pixels.
        public static Symbol[] ReadBytes(byte[] rgb, int w, int h) {
            lock (gate) {
                Ready();
                // Brought to one size: the middle frame, a seventh of the row's width, 24 cells wide.
                int W = Pw * 7, H = Math.Max(8, (int)Math.Round((double)W * h / w)); double k = (double)w / W;
                var px = Shrink(rgb, w, h, W, H);
                var tall = new[] { 1.05, 1.25 }; double deg = Math.PI / 180;
                Pose mp, sp;
                var mid = Look(px, W, H, Around(W / 2.0, H / 2.0, 7.5, 7.5, new[] { 19.0, 23, 28, 33 }, tall, 0, 24 * deg, 6 * deg), out mp);
                var got = new[] { null, mid, null };
                // The two beside it, from the middle one's size and turn when that is sure.
                bool sure = mid.Number > 0;
                double mw = sure ? mp.W : Pw, mt = sure ? mp.Turn : 0, mx = sure ? mp.X : W / 2.0, my = sure ? mp.Y : H / 2.0;
                if (!sure) { mid.X = mx; mid.Y = my; mid.Width = mw; }
                for (int side = -1; side <= 1; side += 2) {
                    double x = mx + side * 1.6 * mw, y = my + side * 1.6 * mw * Math.Tan(mt);
                    var s = Look(px, W, H, Around(x, y, 0.3 * mw, sure ? 7.5 : 12.5, new[] { mw * 0.85, mw, mw * 1.15 }, tall, mt, (sure ? 12 : 24) * deg, 6 * deg), out sp);
                    if (s.Number == 0) { s.X = x; s.Y = y; s.Width = mw; }   // where it should be, for its place in the box
                    got[side + 1] = s;
                }
                foreach (var g in got) { g.X *= k; g.Y *= k; g.Width *= k; }
                return got;
            }
        }
        // The same from the game's picture and the row found in it.
        public static Symbol[] Read(Bitmap b, Rectangle row)
        {
            var r = Rectangle.Intersect(row, new Rectangle(0, 0, b.Width, b.Height)); int w = r.Width, h = r.Height; if (w < 8 || h < 8) return new Symbol[0];
            return ReadBytes(Bytes(b, r), w, h);
        }
        // A part of a picture as red, green, blue bytes.
        internal static byte[] Bytes(Bitmap b, Rectangle r)
        {
            int w = r.Width, h = r.Height;
            var d = b.LockBits(r, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); var o = new byte[w * h * 3];
            try {
                var line = new byte[w * 3];
                for (int y = 0; y < h; y++) { Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), line, 0, line.Length); int p = y * w * 3; for (int x = 0; x < line.Length; x += 3) { o[p + x] = line[x + 2]; o[p + x + 1] = line[x + 1]; o[p + x + 2] = line[x]; } }
            } finally { b.UnlockBits(d); }
            return o;
        }
        // The part of the row worth showing, so that the box covers little of the game (the owner, 2026-12-27: "The vault joker
        // window is too wide"): the three symbols with a narrow rim. With one not known its place is worked out from the other
        // two, with a wider rim; with fewer known, the whole row.
        public static Rectangle Shown(Symbol[] s, Rectangle row)
        {
            if (s == null || s.Length != 3) return row;
            int a = s[0].Number != 0 ? 0 : 1, b = s[2].Number != 0 ? 2 : 1; if (a == b || s[a].Number == 0 || s[b].Number == 0) return row;
            double step = (s[b].X - s[a].X) / (b - a), fall = (s[b].Y - s[a].Y) / (b - a), w = Math.Max(s[a].Width, s[b].Width), rim = s[1].Number != 0 && b - a == 2 ? 0.68 : 0.9;
            double x0 = s[a].X - a * step, x2 = x0 + 2 * step, y0 = s[a].Y - a * fall, y2 = y0 + 2 * fall; if (step < 0.8 * w) return row;
            int l = (int)Math.Max(0, x0 - rim * w), r = (int)Math.Min(row.Width, x2 + rim * w), t = (int)Math.Max(0, Math.Min(y0, y2) - 0.8 * w), f = (int)Math.Min(row.Height, Math.Max(y0, y2) + 0.8 * w);
            return r - l < row.Width / 4 || f - t < row.Height / 4 ? row : new Rectangle(row.X + l, row.Y + t, r - l, f - t);
        }
        // Brought to W x H, each pixel the mean of the area under it.
        internal static byte[] Shrink(byte[] a, int w, int h, int W, int H) { return Shrink(a, w, h, W, H, 0, H); }
        // Only: the rows of the answer that are wanted (the others stay black).
        internal static byte[] Shrink(byte[] a, int w, int h, int W, int H, int first, int end) {
            return Shrink(delegate(int y, out int at) { at = y * w * 3; return a; }, w, h, W, H, first, end, new byte[W * H * 3]);
        }
        // One row of a picture, red, green, blue: the array it is in and where in it the row begins.
        internal delegate byte[] RowOf(int y, out int at);
        // Into: where the answer goes, all black.
        internal static byte[] Shrink(RowOf rows, int w, int h, int W, int H, int first, int end, byte[] into) {
            // Each row's part is added up across first and then down, with the columns' shares worked out once (a picture of the
            // whole window comes several times a second).
            var o = into; double sx = (double)w / W, sy = (double)h / H; int most = (int)sx + 2;
            var from = new int[W]; var share = new float[W * most];
            for (int x = 0; x < W; x++) { double x0 = x * sx, x1 = x0 + sx; from[x] = (int)x0; for (int j = 0; j < most; j++) { int xx = from[x] + j; if (xx < w) share[x * most + j] = (float)Math.Max(0, (Math.Min(xx + 1, x1) - Math.Max(xx, x0)) / sx); } }
            var line = new float[W * 3]; var sum = new float[W * 3]; int have = -1;
            for (int y = first; y < end; y++) {
                double y0 = y * sy, y1 = y0 + sy; Array.Clear(sum, 0, sum.Length); double all = 0;
                for (int yy = (int)y0; yy < y1 && yy < h; yy++) {
                    float k = (float)(Math.Min(yy + 1, y1) - Math.Max(yy, y0)); if (k <= 1e-6) continue; all += k;
                    if (have != yy) {
                        have = yy; int row; var a = rows(yy, out row);
                        for (int x = 0; x < W; x++) {
                            float r = 0, g = 0, b = 0; int i = row + from[x] * 3, q = x * most;
                            for (int j = 0; j < most; j++, i += 3, q++) { float u = share[q]; if (u <= 0) continue; r += u * a[i]; g += u * a[i + 1]; b += u * a[i + 2]; }
                            line[x * 3] = r; line[x * 3 + 1] = g; line[x * 3 + 2] = b;
                        }
                    }
                    for (int x = 0; x < line.Length; x++) sum[x] += k * line[x];
                }
                float by = (float)(1 / all); int p = y * W * 3; for (int x = 0; x < sum.Length; x++) o[p + x] = (byte)Math.Min(255, sum[x] * by + 0.5f);
            }
            return o;
        }
    }

    // (2026-12-27, the owner: "The screen should highlight the console that should be pressed based on the order of the vault
    // code.") The signs in a whole picture of the vault: a console's, with the light of its foot under it, and the small ones over
    // the pillar, one for each console pressed: the first turned to the left, the second upright (the third ends the code).
    public class VaultSign { public int Number, Place; public double X, Y, W, H, Turn, Lean, Fit, Lead, Foot; public bool Left, Kept; public int Missed;   // Place: 0 a console's, 1 or 2 over the pillar. Left: told only as the one symbol left, the other four being told
        // Kept: told for sure in two looks or more and followed since; Missed: for so many looks it was not seen where it should be.
        public VaultSign At(double x, double y) { var s = (VaultSign)MemberwiseClone(); s.X = x; s.Y = y; return s; }
    }
    public static class VaultSigns
    {
        const int Rows = 540;   // the picture is looked at this high
        const double Tall = 1.28;
        const int MinTint = 24, MaxTint = 70;   // by how much a frame's green and blue together stand over twice its red, beyond the mean round it
        static readonly double[] FrameU = { -0.47, -0.3, 0.3, 0.47, -0.47, -0.3, 0.3, 0.47, -0.47, -0.47, -0.47, -0.47, 0.47, 0.47, 0.47, 0.47 };
        static readonly double[] FrameV = { -0.475, -0.475, -0.475, -0.475, 0.475, 0.475, 0.475, 0.475, -0.35, -0.2, 0.2, 0.35, -0.35, -0.2, 0.2, 0.35 };

        static readonly double[] Leans = { 1, 0.8, 0.5, 0 };

        // (2026-12-27, the helper's memory) A look's arrays, used again by the next one of the same size: about 6 MB, made anew
        // several times a second before and, being large, left lying until .NET's rare full collection. Let go with the finder.
        internal sealed class Room
        {
            public byte[] Px, On; public int[] C, Light, Tint; public byte[] Raw; public readonly byte[][] Blue = new byte[10][];
            public void Ready(int w, int h)
            {
                if (Px == null || Px.Length != w * h * 3 || C.Length != (w + 1) * (h + 1)) { Px = new byte[w * h * 3]; On = new byte[w * h]; C = new int[(w + 1) * (h + 1)]; Light = new int[C.Length]; Tint = new int[C.Length]; return; }
                Array.Clear(Px, 0, Px.Length); Array.Clear(On, 0, On.Length); Array.Clear(C, 0, C.Length);
            }
        }

        internal sealed class Look
        {
            public readonly byte[] Px, On; public readonly int W, H, R; public readonly int[] C; public readonly double K; readonly byte[][] Blue; readonly Room room; readonly bool[] blueDone = new bool[10]; int cell; byte[] blue; int bw, bh; readonly float[] v = new float[VaultCode.rough.Cells.Length * 3], vw = new float[VaultCode.whole.Cells.Length * 3], vi = new float[VaultCode.inner.Cells.Length * 3];
            // Top, foot: the rows of the picture to look at. On: where it is lighter and bluer than what is round it, as a sign's frame is in any light; C: its count up to each corner, for the count in any box.
            // Room: arrays an earlier look of the same size used, or null.
            public Look(VaultCode.RowOf rows, int w, int h, double top, double foot, Room room)
            {
                K = h / (double)Rows; W = (int)Math.Round(w / K); H = Rows; int first = Math.Max(0, (int)(top / K)), end = Math.Min(H, (int)(foot / K) + 1); R = W + 1;
                this.room = room = room ?? new Room(); room.Ready(W, H); On = room.On; C = room.C; Blue = room.Blue; Px = VaultCode.Shrink(rows, w, h, W, H, first, end, room.Px); var px = Px;
                // How light and how blue a pixel is, against the mean round it: a vault can be dark, or all in blue light.
                var light = room.Light; var tint = room.Tint; int q = 10;
                for (int y = first, i = first * W * 3; y < end; y++) { int a = 0, c = 0; for (int x = 0; x < W; x++, i += 3) { int l = px[i + 1] + px[i + 2]; a += l; c += l - 2 * px[i]; int o = (y + 1) * R + x + 1; light[o] = (y > first ? light[o - R] : 0) + a; tint[o] = (y > first ? tint[o - R] : 0) + c; } }
                // The first time round only every third pixel each way, to see how strong the blue of the strongest places is.
                int least = 0; var count = new int[512];
                for (int round = 0, step = 3; round < 2; round++, step = 1) {
                    for (int y = first; y < end; y += step) {
                        int run = 0, y0 = Math.Max(first, y - q), y1 = Math.Min(end, y + q + 1), up = y0 * R, down = y1 * R; bool top0 = y0 == first;
                        for (int x = 0, i = y * W * 3; x < W; x += step, i += 3 * step) {
                            int l = px[i + 1] + px[i + 2], c = l - 2 * px[i], x0 = Math.Max(0, x - q), x1 = Math.Min(W, x + q + 1), n = (x1 - x0) * (y1 - y0);
                            if (l > 60 && px[i + 2] < 2 * px[i + 1] + 20 && l * n * 4 > 5 * (light[down + x1] - light[down + x0] - (top0 ? 0 : light[up + x1] - light[up + x0]))) {
                                int over = c * n - (tint[down + x1] - tint[down + x0] - (top0 ? 0 : tint[up + x1] - tint[up + x0]));
                                if (round == 0) { if (over > 0) count[Math.Min(511, over / n)]++; }
                                else if (over > least * n) { On[y * W + x] = 1; run++; }
                            }
                            if (round == 1) C[(y + 1) * R + x + 1] = C[y * R + x + 1] + run;
                        }
                    }
                    if (round == 0) { int few = (end - first) * W / 9 / 250, at = 511; for (int sum = 0; at > 0 && (sum += count[at]) < few; at--) { } least = Math.Max(MinTint, Math.Min(MaxTint, (int)(0.38 * at))); }
                }
                for (int y = end; y < H; y++) Array.Copy(C, y * R, C, (y + 1) * R, R);
            }
            // Is there enough of that blue in the box round here?
            public bool Some(double x, double y, double pw, double ph)
            {
                int x0 = (int)(x - pw / 2), y0 = (int)(y - ph / 2), x1 = (int)(x + pw / 2), y1 = (int)(y + ph / 2);
                return C[y1 * R + x1] - C[y0 * R + x1] - C[y1 * R + x0] + C[y0 * R + x0] >= 0.06 * pw * ph;
            }
            // A small sign over the pillar here? The first is turned to the left, the second stands upright
            // (looked for in one small place only, so less of its frame has to be there).
            public void Small(double x, double y, double pw, int place, int symbol, List<VaultCode.Pose> found, List<int> which)
            {
                double ph = pw * Tall * (place == 1 ? 1.1 : 1.2), turn = place == 1 ? -0.77 : 0;
                for (int m = place == 1 ? 3 : 1; m > 0; m--, turn -= 0.1) if (Framed(x, y, pw, ph, turn, 0, place == 1 ? 11 : 8)) Rough(new VaultCode.Pose { X = x, Y = y, W = pw, H = ph, Turn = turn }, symbol, 0.45, found, which);
            }
            // The marked pixels as cells of so many pixels, each with its neighbours: a wide sign may lie a few pixels off.
            public void Cells(int q)
            {
                cell = q = Math.Min(q, Blue.Length - 1); bw = (W + q - 1) / q; bh = (H + q - 1) / q;
                if (!blueDone[q]) {
                    if (room.Raw == null || room.Raw.Length < bw * bh) room.Raw = new byte[bw * bh]; else Array.Clear(room.Raw, 0, bw * bh);
                    var a = room.Raw; for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) if (On[y * W + x] != 0) a[y / q * bw + x / q] = 1;
                    var b = Blue[q]; if (b == null || b.Length != bw * bh) b = new byte[bw * bh]; else Array.Clear(b, 0, b.Length); for (int y = 1; y < bh - 1; y++) for (int x = 1; x < bw - 1; x++) { int i = y * bw + x; if ((a[i] | a[i - 1] | a[i + 1] | a[i - bw] | a[i + bw]) != 0) b[i] = 1; }
                    Blue[q] = b; blueDone[q] = true;
                }
                blue = Blue[q];
            }
            // How many of 16 places on its frame are marked.
            public bool Framed(double x, double y, double w, double h, double turn, double lean, int least)
            {
                double c = Math.Cos(turn), s = Math.Sin(turn); int n = 0;
                for (int i = 0; i < FrameU.Length; i++) {
                    double a = FrameU[i] * w, b = FrameV[i] * h; int px = (int)(x + a * c - b * s + lean * b), py = (int)(y + a * s + b * c);
                    if (px >= 0 && py >= 0 && px < W && py < H && blue[py / cell * bw + px / cell] != 0) n++;
                    if (n + FrameU.Length - 1 - i < least) return false;
                }
                return n >= least;
            }
            // A console's sign here? It leans by where it stands in the picture.
            public void Console(double x, double y, double pw, double ph, int only, double least, List<VaultCode.Pose> found, List<int> which)
            {
                double usual = -(x - W / 2.0) / H * 1.1;
                for (int m = 0; m < 4; m++) {
                    if (m > 0 && Math.Abs(usual) < 0.1 * m) continue; double lean = usual * Leans[m];
                    if (Framed(x, y, pw, ph * 0.95, 0, lean, 11)) Rough(new VaultCode.Pose { X = x, Y = y, W = pw, H = ph * 0.95, Lean = lean }, only, least, found, which);
                    if (Framed(x, y, pw, ph * 1.12, 0, lean, 11)) Rough(new VaultCode.Pose { X = x, Y = y, W = pw, H = ph * 1.12, Lean = lean }, only, least, found, which);
                }
            }
            // How well one symbol (only >= 0) or each fits here, roughly: nearest pixels only.
            public void Rough(VaultCode.Pose p, int only, double least, List<VaultCode.Pose> found, List<int> which)
            {
                var m = VaultCode.rough; double c = Math.Cos(p.Turn), s = Math.Sin(p.Turn);
                for (int i = 0; i < m.Cells.Length; i++) {
                    double u = ((m.Cells[i] % 16 + 0.5) / 16 - 0.5) * p.W, q = ((m.Cells[i] / 16 + 0.5) / 20 - 0.5) * p.H;
                    int x = (int)(p.X + u * c - q * s + p.Lean * q), y = (int)(p.Y + u * s + q * c); x = x < 0 ? 0 : x >= W ? W - 1 : x; y = y < 0 ? 0 : y >= H ? H - 1 : y;
                    int o = (y * W + x) * 3; v[i * 3] = Px[o]; v[i * 3 + 1] = Px[o + 1]; v[i * 3 + 2] = Px[o + 2];
                }
                if (!VaultCode.Even(v)) return;
                for (int k = only < 0 ? 0 : only; k < (only < 0 ? VaultCode.Pictures.Length : only + 1); k++) { double f = VaultCode.Dot(v, m.Shapes[k]); if (f > least) { var q = p.With(p.X, p.Y, p.W, p.H, p.Turn); q.Fit = f; found.Add(q); which.Add(k); } }
            }
            double Fit(VaultCode.Pose p, int s) { return VaultCode.Sample(Px, W, H, p, VaultCode.inner, vi) ? Math.Min(p.Fit, VaultCode.Dot(vi, VaultCode.inner.Shapes[s])) : 0; }
            VaultCode.Pose Settle(VaultCode.Pose p, int s)
            {
                var q = p.With(p.X, p.Y, p.W, p.H, p.Turn); q.Fit = VaultCode.Sample(Px, W, H, q, VaultCode.whole, vw) ? VaultCode.Dot(vw, VaultCode.whole.Shapes[s]) : 0;
                return VaultCode.Settle(Px, W, H, q, s, vw, 9, 200, true);
            }
            // A console seen a moment ago, looked for only where it was: its sign as it stands now, or null when it isn't there any
            // more. Whether another symbol fits better is asked only where it stands (a whole look asks it in full).
            public VaultSign Again(VaultSign was)
            {
                int own = was.Number - 1; var p = Settle(new VaultCode.Pose { X = was.X / K, Y = was.Y / K, W = was.W / K, H = was.H / K, Turn = was.Turn, Lean = was.Lean }, own); double fit = Fit(p, own), next = 0;
                if (Math.Abs(p.X * K - was.X) > 0.4 * was.W || Math.Abs(p.Y * K - was.Y) > 0.4 * was.H) return null;
                for (int s = 0; s < VaultCode.Pictures.Length; s++) if (s != own) next = Math.Max(next, VaultCode.Sample(Px, W, H, p, VaultCode.inner, vi) ? VaultCode.Dot(vi, VaultCode.inner.Shapes[s]) : 0);
                return new VaultSign { Number = was.Number, Place = was.Place, X = p.X * K, Y = p.Y * K, W = p.W * K, H = p.H * K, Turn = p.Turn, Lean = p.Lean, Fit = fit, Lead = fit - next, Foot = Foot(Px, W, H, p, was.Place), Left = was.Left };
            }
            // The best places, at most so many, one sign at each: settled by its own symbol, then held against the others there.
            public List<VaultSign> Name(List<VaultCode.Pose> found, List<int> which, int most, int place, double scale, bool wider)
            {
                var at = new int[found.Count]; for (int i = 0; i < at.Length; i++) at[i] = i; Array.Sort(at, (a, b) => found[b].Fit.CompareTo(found[a].Fit));
                var seen = new List<VaultCode.Pose>(); var signs = new List<VaultSign>(); int tried = 0;
                foreach (int i in at) {
                    var p = found[i]; if (tried >= 2 * most || signs.Count >= most) break;
                    if (seen.Exists(q => Math.Abs(q.X - p.X) < 0.5 * Math.Max(q.W, p.W) && Math.Abs(q.Y - p.Y) < 0.5 * Math.Max(q.H, p.H))) continue;
                    seen.Add(p); tried++; int own = which[i]; var o = Settle(p, own); double fit = Fit(o, own), next = 0;
                    // A pale one is tried from a few places and widths round it: it settles on the wall beside it easily.
                    if (wider) foreach (double dx in new[] { -0.15, 0, 0.15 }) foreach (double by in new[] { 0.65, 0.8, 1 }) { var q = Settle(p.With(p.X + dx * p.W, p.Y, p.W * by, p.H, p.Turn), own); double f = Fit(q, own); if (f > fit) { fit = f; o = q; } }
                    if (fit < 0.5 || place > 0 && !VaultSteps.Small(o.W, o.H, fit, Foot(Px, W, H, o, place))) continue;
                    if (place == 0 && !wider && fit < 0.6 && Foot(Px, W, H, o, place) < 0.05) continue;   // no console, and no piece of one that a press could be taken from
                    for (int s = 0; s < VaultCode.Pictures.Length; s++) if (s != own) {
                        var q = Settle(o, s); double f = Fit(q, s);
                        if (f > fit) { next = fit; fit = f; own = s; o = q; } else next = Math.Max(next, f);
                    }
                    seen.Add(o);
                    signs.Add(new VaultSign { Number = own + 1, Place = place, X = o.X * scale, Y = o.Y * scale, W = o.W * scale, H = o.H * scale, Turn = o.Turn, Lean = o.Lean, Fit = fit, Lead = fit - next, Foot = Foot(Px, W, H, o, place) });
                }
                return signs;
            }
        }

        // The signs in a picture of the game's window, looked at whole (VaultFinder does so only now and then).
        // Code: the three symbols, 0 for one not known; the first two are looked for over the pillar.
        public static List<VaultSign> FindBytes(byte[] rgb, int w, int h, int[] code)
        {
            lock (VaultCode.gate) { VaultCode.Ready(); return Whole(new Look(delegate(int y, out int at) { at = y * w * 3; return rgb; }, w, h, 0, h, null), code); }
        }
        static readonly double[] Sizes = { 11.0, 14, 18, 23, 30, 38, 49, 63, 82, 106 };
        internal static List<VaultSign> Whole(Look look, int[] code)
        {
                int W = look.W, H = look.H; double k = look.K; var sizes = Sizes; var found = new List<VaultCode.Pose>(); var which = new List<int>();
                foreach (double pw in sizes) {
                    if (pw < 18) continue; double ph = pw * Tall, d = pw / 10; look.Cells((int)Math.Round(pw / 14));
                    for (double y = ph / 2; y < H - ph / 2; y += d) for (double x = pw / 2; x < W - pw / 2; x += d) if (look.Some(x, y, pw, ph)) look.Console(x, y, pw, ph, -1, 0.4, found, which);
                }
                var signs = look.Name(found, which, 9, 0, k, false);
                // The Joker's own three reels stand close beside each other, all of a size: no consoles.
                var seen = signs.ToArray(); signs.RemoveAll(a => a.Fit >= 0.5 && Array.Exists(seen, b => b != a && b.Fit >= 0.66 && Reels(a, b)));
                // Four consoles told, each once: the fifth is the symbol left, however pale it is (seen from the side, or before a
                // bright wall), if the frame, the lit foot and the drawing go with it better than with any other.
                var sure = signs.FindAll(s => s.Place == 0 && VaultSteps.Sure(s)); int all = 0; foreach (var s in sure) all |= 1 << s.Number - 1;
                int left = sure.Count == 4 ? Array.IndexOf(new[] { 30, 29, 27, 23, 15 }, all) : -1;
                if (left >= 0 && Array.IndexOf(code, left + 1) >= 0) {
                    double low = double.MaxValue, high = 0, top = H, foot = 0; foreach (var s in sure) { low = Math.Min(low, s.W / k); high = Math.Max(high, s.W / k); top = Math.Min(top, (s.Y - s.H) / k); foot = Math.Max(foot, (s.Y + s.H) / k); }
                    found.Clear(); which.Clear();
                    foreach (double pw in sizes) {
                        if (pw < 18 || pw < 0.5 * low || pw > 2 * high) continue; double ph = pw * Tall, d = Math.Max(1.5, pw / 10); look.Cells((int)Math.Round(pw / 14));
                        for (double y = Math.Max(top, ph / 2); y < Math.Min(foot, H - ph / 2); y += d) for (double x = pw / 2; x < W - pw / 2; x += d) {
                            if (sure.Exists(s => Math.Abs(s.X / k - x) < 0.5 * (s.W / k + pw))) continue;
                            look.Console(x, y, pw, ph, left, 0.2, found, which);
                        }
                    }
                    signs.RemoveAll(s => s.Place == 0 && !sure.Contains(s));
                    var last = look.Name(found, which, 4, 0, k, true).FindAll(s => s.Number == left + 1 && s.Fit >= 0.5 && s.Lead >= 0.05 && s.Foot >= VaultSteps.MinFoot);
                    if (last.Count == 1) { last[0].Left = true; signs.Add(last[0]); }
                }
                Over(look, code, signs, null, true); return signs;
        }
        static bool Reels(VaultSign a, VaultSign b)
        {
            double w = (a.W + b.W) / 2, x = Math.Abs(a.X - b.X) / w, y = Math.Abs(a.Y - b.Y) / w;
            return x > 1.1 && x < 1.95 && y < 0.8 && Math.Max(a.W, b.W) < 1.25 * Math.Min(a.W, b.W) && a.Foot < 0.4 && b.Foot < 0.4;
        }
        // The same between whole looks: the consoles only where they were, and the small signs only over them. Null when one of
        // the consoles isn't found there: then a whole look is due.
        // Known: how far the picture moved since then is known, and were has it in it.
        internal static List<VaultSign> Near(Look look, int[] code, List<VaultSign> were, bool first, bool known)
        {
            var signs = new List<VaultSign>(); bool any = false;
            foreach (var was in were) if (was.Place == 0 && !was.Left && !VaultSteps.Sure(was)) signs.Add(was);   // not sure of it: kept as it was, for a press may not lie on it
            foreach (var was in were) if (was.Place == 0 && (was.Left || VaultSteps.Sure(was))) any |= Follow(look, was, known, signs);
            if (!any) return null;
            Over(look, code, signs, were, first); return signs;
        }
        // A console told a moment ago, added to the signs: as it stands now, or, for at most three looks, where it must be now
        // (something may stand before it, or the light is bad). Never where another console is told. True when it was seen.
        internal static bool Follow(Look look, VaultSign was, bool known, List<VaultSign> signs)
        {
            var now = look.Again(was); bool seen = now != null && now.Foot >= VaultSteps.MinFoot && (was.Left ? now.Fit >= 0.5 : VaultSteps.Sure(now) || was.Kept && now.Fit >= 0.55 && now.Lead >= 0.05);
            double w = look.W * look.K; if (!seen && (!known || !was.Kept || was.Missed >= 3 || was.X < 0.4 * was.W || was.X > w - 0.4 * was.W)) return false;
            if (!seen) { now = was.At(was.X, was.Y); now.Missed++; } else now.Kept = !was.Left;
            if (signs.Exists(s => s.Place == 0 && s.Number != now.Number && (s.Left || VaultSteps.Sure(s)) && Math.Abs(s.X - now.X) < 0.6 * Math.Max(s.W, now.W) && Math.Abs(s.Y - now.Y) < 0.6 * Math.Max(s.H, now.H))) return false;
            signs.Add(now); return seen;
        }
        // The small signs over the pillar, added to the consoles': the first press's, looked for over and between the consoles
        // told, and the second's, only beside the first. One seen a moment ago (were) is looked for where it was.
        // Looking for a first press not seen yet is most of the work while the player walks, so only some looks do it (first).
        static void Over(Look look, int[] code, List<VaultSign> signs, List<VaultSign> were, bool first)
        {
            double k = look.K, left = double.MaxValue, right = 0, top = double.MaxValue, foot = 0, least = double.MaxValue;
            foreach (var c in signs) if (c.Left || VaultSteps.Sure(c)) { left = Math.Min(left, c.X / k); right = Math.Max(right, c.X / k); top = Math.Min(top, (c.Y - 4.5 * c.H) / k); foot = Math.Max(foot, c.Y / k); least = Math.Min(least, c.H / k); }
            if (least == double.MaxValue) return;
            left -= 2 * least; right += 2 * least;
            for (int place = 1; place < 3 && code[place - 1] > 0; place++) {
                int symbol = code[place - 1]; var was = were == null ? null : were.Find(s => s.Place == place && s.Number == symbol); var now = was == null ? null : look.Again(was);
                if (place == 1 && was == null && !first) return;
                if (now == null || !VaultSteps.Small(now.W, now.H, now.Fit, now.Foot)) {
                    var found = new List<VaultCode.Pose>(); var which = new List<int>();
                    foreach (double pw in Sizes) {
                        double ph = pw * Tall, d = Math.Max(1, pw / 10); if (pw > 38 || ph > 0.75 * least) break; look.Cells((int)Math.Round(pw / 14));
                        // (at the same places in every look)
                        double y0 = ph / 2 + d * Math.Max(0, Math.Floor((top - ph / 2) / d)), x0 = pw / 2 + d * Math.Max(0, Math.Floor((left - pw / 2) / d));
                        for (double y = y0; y < Math.Min(foot, look.H - ph / 2); y += d) for (double x = x0; x < Math.Min(right, look.W - pw / 2); x += d) if (look.Some(x, y, pw, ph)) look.Small(x, y, pw, place, symbol - 1, found, which);
                    }
                    var named = look.Name(found, which, 4, place, k, false).FindAll(s => s.Number == symbol && s.Lead >= 0.03 && !signs.Exists(c => VaultSteps.On(s, c))); if (named.Count == 0) return;
                    named.Sort((a, b) => b.Fit.CompareTo(a.Fit)); now = named[0];
                }
                signs.Add(now); left = (now.X + now.W) / k; right = (now.X + 5.2 * now.W) / k; top = (now.Y - 2.2 * now.H) / k; foot = (now.Y + 0.5 * now.H) / k;
            }
        }
        // How much of the place just under a sign is the pale light of a console's foot: below it or a little to a
        // side, for a sign seen from the side.
        static double Foot(byte[] px, int w, int h, VaultCode.Pose p, int place)
        {
            // As light as the sign's own frame, or nearly, whatever the light in the vault, and a little blue. For a small sign
            // over the pillar, which has none: as light as a foot at full light.
            var own = new int[16]; int k = 0; double c = Math.Cos(p.Turn), t = Math.Sin(p.Turn);
            for (int m = 0; m < 16; m++) {
                int best = 0; for (int d = -1; d <= 1; d++) for (int e = -1; e <= 1; e++) { double u = FrameU[m] * p.W, v = FrameV[m] * p.H; int x = (int)(p.X + u * c - v * t + p.Lean * v) + d, y = (int)(p.Y + u * t + v * c) + e; if (x < 0 || y < 0 || x >= w || y >= h) continue; int i = (y * w + x) * 3; best = Math.Max(best, px[i + 1] + px[i + 2]); }
                own[k++] = best;
            }
            Array.Sort(own); double like = 0.95 * own[10], most = 0;
            for (int m = 0; m < 7; m++) {
                int n = 0, lit = 0; double by = m < 3 ? 0.15 * m * p.Lean * p.H : (m - 5 + (m > 4 ? 1 : 0)) * 0.1 * p.W;
                for (double v = 0.5; v < 0.78; v += 0.04) for (double u = -0.09; u <= 0.091; u += 0.045) {
                    int x = (int)(p.X + u * p.W + p.Lean * v * p.H + by), y = (int)(p.Y + v * p.H); if (x < 0 || y < 0 || x >= w || y >= h) continue;
                    int i = (y * w + x) * 3, l = px[i + 1] + px[i + 2]; n++; if (place > 0 ? px[i] > 105 && px[i + 1] > 180 && px[i + 2] > 175 && px[i + 1] > px[i] + 15 : l > like && l > 1.8 * px[i]) lit++;
                }
                if (n > 0) most = Math.Max(most, lit / (double)n);
            }
            return most;
        }
    }

    // How far the whole picture has moved since the last one, as when the player turns: two small grey pictures laid over each other
    // where they agree best. What stands still on the screen (the player, the game's own signs) is less than what moves. A second pair
    // has only the light blue of the consoles' frames: near things can move while the wall behind them stands.
    internal sealed class VaultShift
    {
        const int H = 128, Most = 40; readonly byte[] fine, rough, blue, blueRough; readonly int W; readonly double k;
        public VaultShift(VaultCode.RowOf rows, int w, int h)
        {
            k = h / (double)H; W = (int)(w / k); fine = new byte[W * H]; rough = new byte[W / 2 * (H / 2)]; blue = new byte[W * H]; blueRough = new byte[W / 2 * (H / 2)];
            // Nine pixels each, three in each of three rows.
            var sum = new int[W]; var lit = new int[W]; var from = new int[W * 3]; for (int i = 0; i < from.Length; i++) from[i] = (int)((i / 3 + (i % 3 + 0.5) / 3) * k) * 3;
            for (int y = 0; y < H; y++) {
                Array.Clear(sum, 0, W); Array.Clear(lit, 0, W);
                for (int m = 0; m < 3; m++) {
                    int at; var rgb = rows((int)((y + (m + 0.5) / 3) * k), out at);
                    for (int j = 0; j < from.Length; j++) { int i = at + from[j]; sum[j / 3] += rgb[i] + 2 * rgb[i + 1] + rgb[i + 2]; if (rgb[i + 1] > 110 && rgb[i + 2] > 130 && rgb[i] < rgb[i + 1] - 25) lit[j / 3]++; }
                }
                for (int x = 0; x < W; x++) { fine[y * W + x] = (byte)(sum[x] / 36); blue[y * W + x] = (byte)(lit[x] * 28); }
            }
            Halve(fine, rough); Halve(blue, blueRough);
        }
        void Halve(byte[] a, byte[] b) { for (int y = 0; y < H / 2; y++) for (int x = 0; x < W / 2; x++) { int i = (2 * y) * W + 2 * x; b[y * (W / 2) + x] = (byte)((a[i] + a[i + 1] + a[i + W] + a[i + W + 1]) / 4); } }
        // The mean difference with the old picture moved by so much; a great one counts no more than 40, so what stands still can't rule.
        // Given up (99) once it is sure to be more than most.
        static double Apart(byte[] a, byte[] b, int w, int h, int dx, int dy, int step, double most)
        {
            int x0 = Math.Max(0, dx), x1 = Math.Min(w, w + dx), y0 = Math.Max(0, dy), y1 = Math.Min(h, h + dy); if (x1 <= x0 || y1 <= y0) return 99;
            int n = ((x1 - x0 + step - 1) / step) * ((y1 - y0 + step - 1) / step), sum = 0; double limit = most * n;
            for (int y = y0; y < y1; y += step) {
                for (int i = y * w + x0, o = (y - dy) * w + x0 - dx, end = y * w + x1; i < end; i += step, o += step) { int d = a[o] - b[i]; if (d < 0) d = -d; sum += d > 40 ? 40 : d; }
                if (sum > limit) return 99;
            }
            return sum / (double)n;
        }
        // From the earlier picture to this one, in the game picture's pixels; false when no place agrees clearly better than the others.
        public bool Since(VaultShift was, bool byBlue, out double x, out double y)
        {
            x = y = 0; if (was == null || was.W != W || was.k != k) return false;
            byte[] ra = byBlue ? was.blueRough : was.rough, rb = byBlue ? blueRough : rough, fa = byBlue ? was.blue : was.fine, fb = byBlue ? blue : fine;
            int w = W / 2, h = H / 2, bx = 0, by = 0; double best = 98, all = 0; int n = 0;
            for (int dy = -12; dy <= 12; dy += 8) for (int dx = -35; dx <= 35; dx += 14) { all += Apart(ra, rb, w, h, dx, dy, 2, 98); n++; }   // (what places that don't agree are like)
            int step = byBlue ? 1 : 2;   // (thin lines are missed by a coarse grid)
            for (int dy = -14; dy <= 14; dy += step) for (int dx = -Most; dx <= Most; dx += step) { double d = Apart(ra, rb, w, h, dx, dy, 2, best); d += 0.004 * (Math.Abs(dx) + Math.Abs(dy)); if (d < best) { best = d; bx = dx; by = dy; } }
            int cx = bx, cy = by; best = 98; for (int dy = cy - 1; dy <= cy + 1; dy++) for (int dx = cx - 1; dx <= cx + 1; dx++) { double d = Apart(ra, rb, w, h, dx, dy, 1, best); if (d < best) { best = d; bx = dx; by = dy; } }
            cx = 2 * bx; cy = 2 * by; best = 98; for (int dy = cy - 1; dy <= cy + 1; dy++) for (int dx = cx - 1; dx <= cx + 1; dx++) { double d = Apart(fa, fb, W, H, dx, dy, 2, best); if (d < best) { best = d; bx = dx; by = dy; } }
            x = bx * k; y = by * k; return best < 0.7 * all / n;
        }
    }

    // The looks one after another: a whole one first, then only where the consoles were, moved as the picture has moved, and a whole
    // one again when none of them is there any more, or after every 30 (7 while a console of the code has not been seen, 3 when
    // the picture has moved on since: it may have come in).
    public class VaultFinder
    {
        readonly int[] code; readonly VaultSigns.Room room = new VaultSigns.Room(); List<VaultSign> were; int near; VaultShift before; double gone;
        public bool Whole { get; private set; }   // was the last look a whole one?
        public bool Known { get; private set; }   // how far the picture moved since the look before, in its pixels, when that is known
        public double MoveX { get; private set; }
        public double MoveY { get; private set; }
        public VaultFinder(int[] code) { this.code = code; }
        // Read from the picture a row at a time, and only the rows a look needs (the whole of it copied out was the largest part
        // of what a look made).
        public List<VaultSign> Find(Bitmap b) { return FindRows(b); }
        List<VaultSign> FindRows(Bitmap b)
        {
            int w = b.Width, h = b.Height; var d = b.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try {
                var line = new byte[w * 3];
                return FindIn(delegate(int y, out int at) {
                    at = 0; Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), line, 0, line.Length);
                    for (int x = 0; x < line.Length; x += 3) { byte blue = line[x]; line[x] = line[x + 2]; line[x + 2] = blue; }
                    return line;
                }, w, h);
            } finally { b.UnlockBits(d); }
        }
        public List<VaultSign> FindBytes(byte[] rgb, int w, int h) { return FindIn(delegate(int y, out int at) { at = y * w * 3; return rgb; }, w, h); }
        List<VaultSign> FindIn(VaultCode.RowOf rows, int w, int h)
        {
            lock (VaultCode.gate) {
                VaultCode.Ready(); List<VaultSign> signs = null; var now = new VaultShift(rows, w, h); var last = before; before = now; var had = were;
                // Followed as the whole picture moved; if none is there, as the light blue moved.
                for (int way = 0; way < 2 && had != null && signs == null; way++) {
                    double x, y; bool known = now.Since(last, way == 1, out x, out y);
                    if (way == 1 && (!known || Math.Abs(x - MoveX) + Math.Abs(y - MoveY) < 8)) break;
                    if (way == 0) { Known = known; MoveX = known ? x : 0; MoveY = known ? y : 0; } else { gone -= Math.Abs(MoveX) + Math.Abs(MoveY); MoveX = x; MoveY = y; }
                    were = had.ConvertAll(s => s.At(s.X + MoveX, s.Y + MoveY)); double wide = 0, top = h, foot = 0;
                    foreach (var s in were) if (s.Place == 0) { wide = Math.Max(wide, s.W); top = Math.Min(top, s.Y - 5 * s.H); foot = Math.Max(foot, s.Y + 1.5 * s.H); }
                    double by = Math.Abs(MoveX) + Math.Abs(MoveY); gone += by;
                    bool all = Array.TrueForAll(code, n => n == 0 || were.Exists(s => s.Place == 0 && s.Number == n && s.Missed == 0 && (s.Left || VaultSteps.Sure(s))));
                    int most = !all ? gone > wide ? 3 : 7 : 30;
                    if (foot <= 0 || near >= most) break;
                    signs = VaultSigns.Near(new VaultSigns.Look(rows, w, h, top, foot, room), code, were, near % 3 == 2, Known);   // (a new press shows in under a second)
                }
                Whole = signs == null; if (Whole) {
                    var look = new VaultSigns.Look(rows, w, h, 0, h, room); signs = VaultSigns.Whole(look, code); near = 0; gone = 0;
                    // Those followed until now, if the whole look isn't sure of them itself.
                    if (were != null) foreach (var s in were) if (s.Kept) {
                        var same = signs.Find(o => o.Place == 0 && o.Number == s.Number && (o.Left || VaultSteps.Sure(o)));
                        if (same == null) { signs.RemoveAll(o => o.Place == 0 && o.Number == s.Number); VaultSigns.Follow(look, s, Known, signs); }
                        else same.Kept = !same.Left && Math.Abs(same.X - s.X) < 0.4 * s.W && Math.Abs(same.Y - s.Y) < 0.4 * s.H;
                    }
                } else near++;
                were = signs; return signs;
            }
        }
    }

    // Which console to mark, from look to look. Rather no mark than a wrong one: a wrong console sets off the vault's alarm.
    public class VaultMark { public double X, Y, W, H, Lean; public string Steps = ""; public bool Next; }   // Steps: "1st", "1st done" once pressed (so that a press seen wrongly shows), "1st, 2nd" when a symbol comes twice
    public class VaultSteps
    {
        public static double MinFit = 0.66, MinLead = 0.12, MinFoot = 0.15;
        static readonly string[] Names = { "1st", "2nd", "3rd" };
        readonly int[] code; int more, still, apart; long first, risen, heard, lastAt; List<VaultSign> last = new List<VaultSign>();
        public int Pressed { get; private set; }   // the consoles pressed, as the signs over the pillar have it; it never goes back
        public int Shown { get; private set; }    // ... as far as the picture alone has shown them
        public int Heard { get; private set; }    // the sounds of a press that counted, and how many of them the picture had not shown
        public int HeardOnly { get; private set; }
        public bool Doubt { get; private set; }   // the picture clearly shows fewer presses than were heard: nothing is next until it agrees
        public bool Seen { get; private set; }     // a sign of the vault was in the last look
        public static bool Sure(VaultSign s) { return s.Kept || s.Fit >= MinFit && s.Lead >= MinLead && s.Foot >= MinFoot && s.H >= 0.85 * s.W; }
        // Can this be a small sign over the pillar: near enough to its symbol, no lit foot under it, not a tall thin piece?
        public static bool Small(double w, double h, double fit, double foot) { return fit >= 0.6 && foot < 0.1 && h < 2.2 * w; }
        // Does it lie on what looks like a console, sure or not? A piece of a console's own frame is no sign (seen in play).
        public static bool On(VaultSign s, VaultSign c) { return c.Place == 0 && c.Fit >= 0.6 && c.H > 1.33 * s.H && Math.Abs(c.X - s.X) < 0.6 * c.W && Math.Abs(c.Y - s.Y) < 0.6 * c.H; }
        public VaultSteps(int[] code) { this.code = code; }
        // The sound of a console pressed rightly, heard at that time (ms). The picture can miss a press from far away. One press
        // must never count as two: a sound near a press just shown is that press, and two sounds close together are one.
        public void Hear(long at)
        {
            if (heard > 0 && Math.Abs(at - heard) < 1500) return;
            heard = at; Heard++;
            if (risen > 0 && risen >= at - 2500) { risen = 0; return; }
            int all = 0; while (all < 3 && code[all] != 0) all++;
            if (Pressed < all) { Pressed++; HeardOnly++; apart = 0; }
        }
        public VaultMark[] Update(List<VaultSign> signs) { return Update(signs, 0, 0, 0); }
        // At: when the picture was taken, in ms, by the clock Hear goes by; moveX, moveY: how far it moved since the last one.
        public VaultMark[] Update(List<VaultSign> signs, long at, double moveX, double moveY)
        {
            // The marks are drawn a little later and stay until the next look: they are set where the picture will be by then. Turning
            // so fast that a frame could come to stand by the wrong console, there is none.
            double part = at > lastAt && lastAt > 0 ? 90.0 / Math.Max(60, at - lastAt) : 0, aheadX = moveX * part, aheadY = moveY * part; lastAt = at;
            var consoles = signs.FindAll(s => s.Place == 0 && (s.Left || Sure(s)));
            Seen = consoles.Count > 0;
            // The signs over the pillar: lower than any console's, without a foot. The second counts only beside the first, at
            // the place it has there: alone it could be a console's far away.
            double least = double.MaxValue; foreach (var c in consoles) least = Math.Min(least, c.H);
            var small = signs.FindAll(s => s.Place > 0 && Small(s.W, s.H, s.Fit, s.Foot) && s.H < 0.75 * least && consoles.Count > 0 && !signs.Exists(c => On(s, c)));
            var one = small.Find(s => s.Place == 1 && s.Number == code[0] && s.Turn < -0.5 && consoles.TrueForAll(c => s.Y < c.Y));
            var two = one == null || code[1] == 0 ? null : small.Find(s => s.Place == 2 && s.Number == code[1] && s.Fit >= 0.7 && Math.Abs(s.Turn) < 0.3 && s.X - one.X > 1.2 * one.W && s.X - one.X < 5 * one.W && one.Y - s.Y > -0.3 * one.H && one.Y - s.Y < 2 * one.H);
            int now = two != null ? 2 : one != null ? 1 : 0;
            // Two looks running must say so.
            if (now > Shown) {
                if (now == still) more++; else { still = now; more = 1; first = at; }
                if (more >= 2) {
                    risen = now > Pressed ? first : 0;   // (heard before: that sound is spoken for)
                    Shown = now; Pressed = Doubt ? now : Math.Max(Pressed, now); Doubt = false; more = 0; still = 0;
                }
            } else { more = 0; still = 0; }
            // The second sign stands beside the first, where it is hardly missed: six looks with the first alone speak against a second press only heard.
            if (Shown < 2 && Pressed > 1 && now == 1) { if (++apart >= 6) Doubt = true; } else if (now != 1) apart = 0;

            var marks = new List<VaultMark>(); var kept = new List<VaultSign>();
            for (int i = 0; i < 3 && code[i] != 0; i++) {
                int first = Array.IndexOf(code, code[i]); if (first < i) continue;   // marked already, with both steps
                // The largest sign of that symbol, if no other is nearly as large, where the last look had it too.
                var of = consoles.FindAll(s => s.Number == code[i]); of.Sort((a, b) => b.W.CompareTo(a.W)); if (of.Count == 0 || of.Count > 1 && of[1].W > of[0].W / 1.5) continue;
                var c = of[0]; kept.Add(c);
                if (!c.Kept && !last.Exists(q => q.Number == c.Number && Math.Abs(q.X + moveX - c.X) < 0.4 * c.W && Math.Abs(q.Y + moveY - c.Y) < 0.4 * c.H)) continue;
                double near = 2 * c.W; foreach (var q in consoles) if (q != c) near = Math.Min(near, Math.Abs(q.X - c.X) + Math.Abs(q.Y - c.Y)); if (Math.Abs(aheadX) + Math.Abs(aheadY) > 0.3 * near) continue;
                string steps = ""; bool next = false; for (int j = i; j < 3 && code[j] != 0; j++) if (code[j] == code[i]) { steps += (steps == "" ? "" : ", ") + Names[j] + (j < (Doubt ? Shown : Pressed) ? " done" : ""); if (j == Pressed && !Doubt) next = true; }
                marks.Add(new VaultMark { X = c.X + aheadX, Y = c.Y + aheadY, W = c.W, H = c.H, Lean = c.Lean, Steps = steps, Next = next });
            }
            last = kept;
            return marks.ToArray();
        }
    }
}
