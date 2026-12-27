// The map reader's matcher (Pantheon.TileMatch.Records, helper/PantheonTileLib.cs) in the form the merging takes
// (tools/PantheonTileMerge.cs): how to lay tile b on tile a. Compiled together with both.
namespace PantheonTileShare {
    public static class RealMatcher {
        // [x, y, dx, dy, ...] in whole numbers, each step from the last whole point, so rounding never adds up.
        public static int[] Pack(Pt[] a) {
            var o = new int[2 * a.Length]; int x = 0, y = 0;
            for (int i = 0; i < a.Length; i++) { int nx = (int)System.Math.Round(a[i].X), ny = (int)System.Math.Round(a[i].Y); o[2 * i] = nx - x; o[2 * i + 1] = ny - y; x = nx; y = ny; }
            return o;
        }
        static int[][] Lines(Tile t) { var o = new int[t.Walls.Length + 1][]; o[0] = Pack(t.Outline); for (int i = 0; i < t.Walls.Length; i++) o[i + 1] = Pack(t.Walls[i]); return o; }
        public static Fit Match(Tile a, Tile b) {
            var f = Pantheon.TileMatch.Records(Lines(b), b.Scale, Lines(a), a.Scale, Pantheon.TileMatch.Between);   // b first: it answers where its first lies on its second
            return new Fit { Score = f[0], Turn = f[1], Dx = f[2], Dy = f[3], Scale = f[4] };
        }
    }
}
