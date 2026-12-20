// Pantheon's picture cut-out (cosmetic looks, step 5): takes the background out of a picture, on this PC only.
//
// It runs U^2-Net's small model (helper\onnx\u2netp.onnx) through ONNX Runtime's C API (helper\onnx\onnxruntime.dll),
// called by P/Invoke, so no managed package is needed. Both files and their licences are in helper\onnx\LICENSES.txt.
//
// What it sends: nothing. The DLL has no network code. ORT's own diagnostic events (ETW) are switched off in this
// process, both ways ONNX Runtime 1.32.0 has (read in its source, tag v1.32.0, commit fab30a46):
//   - ORT_RUNNING_UNIT_TESTS=1 in this process while the runtime starts: WindowsTelemetry's constructor then never
//     registers its ETW provider (onnxruntime/core/platform/windows/telemetry.cc:274), so no event can be written and
//     no trace session can turn it on. Outside ORT's own tests nothing else reads it. The variable is put back as it
//     was once the runtime has started, so programs this process starts never see it.
//   - DisableTelemetryEvents right after CreateEnv, before any session (onnxruntime_c_api.cc:311).
// Both hold for 1.32.0 only: a new version must be read again (the suite pins the DLL's SHA-256).
//
// The function table's positions below are from 1.32.0's onnxruntime_c_api.h (struct OrtApi), checked against the
// same release's C# binding (NativeMethods.shared.cs); Load refuses any other version.

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;

namespace Pantheon
{
    public class CutoutResult
    {
        public bool Ok;                // a cut-out that passed the sanity check
        public string Reason = "";     // why not, in plain words
        public Bitmap Picture;         // the cut-out (32-bit, with transparency), or null
        public double Coverage;        // the share of the picture the mask keeps (0..1)
        public double MainBlob;        // the share of what is kept that is in its biggest piece (0..1)
        public double Ms;              // how long the model took
        // (2026-12-19) Where its time went: waiting for another cut-out, opening the model, running it (ms).
        public double WaitMs, OpenMs, RunMs;
    }

    public static class Cutout
    {
        public const string Version = "1.32.0";
        public const int Side = 320;
        public static int Threads = 2;
        public static int TimeoutMs = 20000;
        // (2026-12-19) The model's thread runs at the helper's own priority. BelowNormal let any busy thread of the
        // helper's (its readers, the game data, EE.log) starve it: in the suite, at Idle, a cut-out of half a second
        // took over 20 s. It still is polite to the game: two threads at most, and the helper itself runs as any app.
        public static ThreadPriority Priority = ThreadPriority.Normal;
        public static bool Lean = true;   // no memory pattern, no CPU arena: far less memory held for one picture at a time

        // For the checks: what Load did.
        public static bool Loaded { get { return api != IntPtr.Zero; } }
        public static bool TelemetryOff;          // DisableTelemetryEvents returned no error
        public static bool UnitTestsSwitchSet;    // ORT_RUNNING_UNIT_TESTS was 1 while the runtime started
        public static bool SessionOpen { get { return session != IntPtr.Zero; } }
        public static string LoadedFrom = "";
        public static string Problem = "";

        // ---- the C API ----
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr LoadLibraryExW(string path, IntPtr file, uint flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
        static extern IntPtr GetProcAddress(IntPtr module, string name);
        const uint LOAD_WITH_ALTERED_SEARCH_PATH = 0x8;

        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr GetApiBaseFn();
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr GetApiFn(uint version);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr GetVersionStringFn();
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr GetErrorMessageFn(IntPtr status);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void ReleaseFn(IntPtr p);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr CreateEnvFn(int level, IntPtr logId, out IntPtr env);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr OneFn(IntPtr p);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr OutFn(out IntPtr p);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr SetIntFn(IntPtr options, int n);
        [UnmanagedFunctionPointer(CallingConvention.StdCall, CharSet = CharSet.Unicode)]
        delegate IntPtr CreateSessionFn(IntPtr env, [MarshalAs(UnmanagedType.LPWStr)] string path, IntPtr options, out IntPtr session);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr GetNameFn(IntPtr session, UIntPtr index, IntPtr allocator, out IntPtr name);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr FreeFn(IntPtr allocator, IntPtr p);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr CpuInfoFn(int allocatorType, int memType, out IntPtr info);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate IntPtr TensorFn(IntPtr info, IntPtr data, UIntPtr bytes, long[] shape, UIntPtr shapeLen, int type, out IntPtr value);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr DataFn(IntPtr value, out IntPtr data);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr CountFn(IntPtr info, out UIntPtr count);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate IntPtr RunFn(IntPtr session, IntPtr runOptions, IntPtr[] inNames, IntPtr[] inputs, UIntPtr inCount,
            IntPtr[] outNames, UIntPtr outCount, IntPtr[] outputs);

        // Positions in struct OrtApi (1.32.0).
        const int I_GetErrorMessage = 2, I_CreateEnv = 3, I_DisableTelemetryEvents = 6, I_CreateSession = 7, I_Run = 9,
            I_CreateSessionOptions = 10, I_DisableMemPattern = 17, I_DisableCpuMemArena = 19, I_SetGraphOptimizationLevel = 23, I_SetIntraOpNumThreads = 24,
            I_SetInterOpNumThreads = 25, I_SessionGetInputName = 36, I_SessionGetOutputName = 37,
            I_CreateTensorWithData = 49, I_GetTensorMutableData = 51, I_GetTensorShapeElementCount = 64,
            I_GetTensorTypeAndShape = 65, I_CreateCpuMemoryInfo = 69, I_AllocatorFree = 76,
            I_GetAllocatorWithDefaultOptions = 78, I_ReleaseEnv = 92, I_ReleaseStatus = 93, I_ReleaseMemoryInfo = 94,
            I_ReleaseSession = 95, I_ReleaseValue = 96, I_ReleaseTensorTypeAndShapeInfo = 99, I_ReleaseSessionOptions = 100;
        const uint ApiVersion = 32;
        const int ORT_LOGGING_LEVEL_FATAL = 4, ORT_ENABLE_ALL = 99, ONNX_FLOAT = 1, OrtDeviceAllocator = 0, OrtMemTypeDefault = 0;

        static readonly object gate = new object();
        static IntPtr api = IntPtr.Zero, env = IntPtr.Zero, session = IntPtr.Zero, memInfo = IntPtr.Zero;
        static string inName = "", outName = "";
        public static string ModelPath = "";

        static T Fn<T>(int index) where T : class
        {
            IntPtr p = Marshal.ReadIntPtr(api, index * IntPtr.Size);
            if (p == IntPtr.Zero) throw new InvalidOperationException("ONNX Runtime has no function at " + index);
            return Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T;
        }

        static void Check(IntPtr status, string what)
        {
            if (status == IntPtr.Zero) return;
            string text = Marshal.PtrToStringAnsi(Fn<GetErrorMessageFn>(I_GetErrorMessage)(status)) ?? "";
            Fn<ReleaseFn>(I_ReleaseStatus)(status);
            throw new InvalidOperationException(what + ": " + text);
        }

        // Loads the runtime and starts it with its telemetry off. Safe to call again; false (with Problem) when it can't.
        public static bool Load(string dllPath)
        {
            lock (gate)
            {
                if (api != IntPtr.Zero) return true;
                Problem = "";
                string before = Environment.GetEnvironmentVariable("ORT_RUNNING_UNIT_TESTS");
                try
                {
                    // Before the library loads: its environment object (and with it the ETW provider) may be made
                    // as soon as anything in it asks for one.
                    Environment.SetEnvironmentVariable("ORT_RUNNING_UNIT_TESTS", "1");
                    UnitTestsSwitchSet = true;
                    IntPtr module = LoadLibraryExW(dllPath, IntPtr.Zero, LOAD_WITH_ALTERED_SEARCH_PATH);
                    if (module == IntPtr.Zero) { Problem = "onnxruntime.dll did not load (error " + Marshal.GetLastWin32Error() + ")"; return false; }
                    IntPtr getBase = GetProcAddress(module, "OrtGetApiBase");
                    if (getBase == IntPtr.Zero) { Problem = "onnxruntime.dll has no OrtGetApiBase"; return false; }
                    IntPtr apiBase = ((GetApiBaseFn)Marshal.GetDelegateForFunctionPointer(getBase, typeof(GetApiBaseFn)))();
                    IntPtr verPtr = ((GetVersionStringFn)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(apiBase, IntPtr.Size), typeof(GetVersionStringFn)))();
                    string version = Marshal.PtrToStringAnsi(verPtr) ?? "";
                    if (version != Version) { Problem = "onnxruntime.dll is version " + version + ", not " + Version; return false; }
                    IntPtr a = ((GetApiFn)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(apiBase, 0), typeof(GetApiFn)))(ApiVersion);
                    if (a == IntPtr.Zero) { Problem = "onnxruntime.dll has no API version " + ApiVersion; return false; }
                    api = a;
                    IntPtr logId = Marshal.StringToHGlobalAnsi("Pantheon");
                    try { Check(Fn<CreateEnvFn>(I_CreateEnv)(ORT_LOGGING_LEVEL_FATAL, logId, out env), "CreateEnv"); }
                    finally { Marshal.FreeHGlobal(logId); }
                    Check(Fn<OneFn>(I_DisableTelemetryEvents)(env), "DisableTelemetryEvents");
                    TelemetryOff = true;
                    Check(Fn<CpuInfoFn>(I_CreateCpuMemoryInfo)(OrtDeviceAllocator, OrtMemTypeDefault, out memInfo), "CreateCpuMemoryInfo");
                    LoadedFrom = dllPath;
                    return true;
                }
                catch (Exception e)
                {
                    Problem = e.Message;
                    return false;
                }
                finally
                {
                    Environment.SetEnvironmentVariable("ORT_RUNNING_UNIT_TESTS", before);
                }
            }
        }

        static void OpenSession()
        {
            if (session != IntPtr.Zero) return;
            IntPtr options;
            Check(Fn<OutFn>(I_CreateSessionOptions)(out options), "CreateSessionOptions");
            try
            {
                Check(Fn<SetIntFn>(I_SetIntraOpNumThreads)(options, Math.Max(1, Threads)), "SetIntraOpNumThreads");
                Check(Fn<SetIntFn>(I_SetInterOpNumThreads)(options, 1), "SetInterOpNumThreads");
                Check(Fn<SetIntFn>(I_SetGraphOptimizationLevel)(options, ORT_ENABLE_ALL), "SetSessionGraphOptimizationLevel");
                if (Lean)
                {
                    Check(Fn<OneFn>(I_DisableMemPattern)(options), "DisableMemPattern");
                    Check(Fn<OneFn>(I_DisableCpuMemArena)(options), "DisableCpuMemArena");
                }
                IntPtr s;
                Check(Fn<CreateSessionFn>(I_CreateSession)(env, ModelPath, options, out s), "CreateSession");
                session = s;
            }
            finally { Fn<ReleaseFn>(I_ReleaseSessionOptions)(options); }
            IntPtr alloc, name;
            Check(Fn<OutFn>(I_GetAllocatorWithDefaultOptions)(out alloc), "GetAllocatorWithDefaultOptions");
            Check(Fn<GetNameFn>(I_SessionGetInputName)(session, UIntPtr.Zero, alloc, out name), "SessionGetInputName");
            inName = Marshal.PtrToStringAnsi(name) ?? ""; Fn<FreeFn>(I_AllocatorFree)(alloc, name);
            Check(Fn<GetNameFn>(I_SessionGetOutputName)(session, UIntPtr.Zero, alloc, out name), "SessionGetOutputName");
            outName = Marshal.PtrToStringAnsi(name) ?? ""; Fn<FreeFn>(I_AllocatorFree)(alloc, name);
        }

        // Frees the model (about its size in memory, and ORT's buffers). The runtime itself stays loaded.
        public static void CloseSession()
        {
            lock (gate)
            {
                if (session == IntPtr.Zero) return;
                Fn<ReleaseFn>(I_ReleaseSession)(session);
                session = IntPtr.Zero;
            }
        }

        // The model's mask for a picture: Side x Side values in 0..1 (min-max scaled, as rembg does).
        // The model's input for a picture already made Side x Side: read on the caller's thread, so the bitmap can be
        // let go whatever the model's thread does after.
        static float[] Prepare(Bitmap small)
        {
            int n = Side * Side;
            float[] input = new float[3 * n];
            BitmapData d = small.LockBits(new Rectangle(0, 0, Side, Side), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            byte[] px = new byte[d.Stride * Side];
            try { Marshal.Copy(d.Scan0, px, 0, px.Length); } finally { small.UnlockBits(d); }
            int stride = d.Stride, max = 1;
            for (int y = 0; y < Side; y++) for (int x = 0; x < Side; x++)
            {
                int o = y * stride + x * 4;
                max = Math.Max(max, Math.Max(px[o], Math.Max(px[o + 1], px[o + 2])));
            }
            float[] mean = { 0.485f, 0.456f, 0.406f }, std = { 0.229f, 0.224f, 0.225f };
            for (int y = 0; y < Side; y++) for (int x = 0; x < Side; x++)
            {
                int o = y * stride + x * 4, i = y * Side + x;
                input[i] = (px[o + 2] / (float)max - mean[0]) / std[0];          // R (the bitmap is BGRA)
                input[n + i] = (px[o + 1] / (float)max - mean[1]) / std[1];      // G
                input[2 * n + i] = (px[o] / (float)max - mean[2]) / std[2];      // B
            }
            return input;
        }

        static float[] Mask(float[] input)
        {
            int n = Side * Side;
            GCHandle pin = GCHandle.Alloc(input, GCHandleType.Pinned);
            IntPtr tensor = IntPtr.Zero;
            IntPtr[] outputs = new IntPtr[1];
            IntPtr inN = Marshal.StringToHGlobalAnsi(inName), outN = Marshal.StringToHGlobalAnsi(outName);
            try
            {
                Check(Fn<TensorFn>(I_CreateTensorWithData)(memInfo, pin.AddrOfPinnedObject(), (UIntPtr)(input.Length * 4),
                    new long[] { 1, 3, Side, Side }, (UIntPtr)4, ONNX_FLOAT, out tensor), "CreateTensorWithDataAsOrtValue");
                Check(Fn<RunFn>(I_Run)(session, IntPtr.Zero, new[] { inN }, new[] { tensor }, (UIntPtr)1, new[] { outN }, (UIntPtr)1, outputs), "Run");
                IntPtr shapeInfo; UIntPtr count;
                Check(Fn<DataFn>(I_GetTensorTypeAndShape)(outputs[0], out shapeInfo), "GetTensorTypeAndShape");
                try { Check(Fn<CountFn>(I_GetTensorShapeElementCount)(shapeInfo, out count), "GetTensorShapeElementCount"); }
                finally { Fn<ReleaseFn>(I_ReleaseTensorTypeAndShapeInfo)(shapeInfo); }
                if ((ulong)count < (ulong)n) throw new InvalidOperationException("the model gave " + count + " values, not " + n);
                IntPtr data;
                Check(Fn<DataFn>(I_GetTensorMutableData)(outputs[0], out data), "GetTensorMutableData");
                float[] mask = new float[n];
                Marshal.Copy(data, mask, 0, n);
                float lo = float.MaxValue, hi = float.MinValue;
                foreach (float v in mask) { if (v < lo) lo = v; if (v > hi) hi = v; }
                float span = hi - lo > 1e-6f ? hi - lo : 1f;
                for (int i = 0; i < n; i++) mask[i] = (mask[i] - lo) / span;
                return mask;
            }
            finally
            {
                if (outputs[0] != IntPtr.Zero) Fn<ReleaseFn>(I_ReleaseValue)(outputs[0]);
                if (tensor != IntPtr.Zero) Fn<ReleaseFn>(I_ReleaseValue)(tensor);
                Marshal.FreeHGlobal(inN); Marshal.FreeHGlobal(outN);
                pin.Free();
            }
        }

        // The share of the kept pixels (mask over 0.5) that sit in the biggest 4-connected piece.
        public static double MainPiece(float[] mask, int side)
        {
            int n = side * side, kept = 0, best = 0;
            int[] seen = new int[n];
            Stack<int> todo = new Stack<int>();
            for (int s = 0; s < n; s++)
            {
                if (seen[s] != 0 || mask[s] <= 0.5f) continue;
                int size = 0; todo.Push(s); seen[s] = 1;
                while (todo.Count > 0)
                {
                    int p = todo.Pop(); size++;
                    int x = p % side, y = p / side;
                    if (x > 0 && seen[p - 1] == 0 && mask[p - 1] > 0.5f) { seen[p - 1] = 1; todo.Push(p - 1); }
                    if (x < side - 1 && seen[p + 1] == 0 && mask[p + 1] > 0.5f) { seen[p + 1] = 1; todo.Push(p + 1); }
                    if (y > 0 && seen[p - side] == 0 && mask[p - side] > 0.5f) { seen[p - side] = 1; todo.Push(p - side); }
                    if (y < side - 1 && seen[p + side] == 0 && mask[p + side] > 0.5f) { seen[p + side] = 1; todo.Push(p + side); }
                }
                kept += size; if (size > best) best = size;
            }
            return kept == 0 ? 0 : best / (double)kept;
        }

        // Cuts the background out of a picture. Never throws: a picture it can't cut gives Ok = false and a Reason,
        // and the caller keeps the plain picture. The model runs on its own thread at below-normal priority.
        public static CutoutResult Run(Bitmap source)
        {
            CutoutResult r = new CutoutResult();
            if (source == null || source.Width < 16 || source.Height < 16 || source.Width > 8192 || source.Height > 8192)
            { r.Reason = "the picture is too small or too big"; return r; }
            if (api == IntPtr.Zero) { r.Reason = "the cut-out isn't loaded" + (Problem.Length > 0 ? " (" + Problem + ")" : ""); return r; }
            float[] mask = null; Exception failed = null;
            float[] input;
            using (Bitmap small = new Bitmap(Side, Side, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(small))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(source, new Rectangle(0, 0, Side, Side));
                }
                input = Prepare(small);
            }
            var watch = System.Diagnostics.Stopwatch.StartNew();
            // 0 waiting for another cut-out, 1 opening the model, 2 running it, 3 done; and when each step ended.
            int[] phase = { 0 }; double[] at = new double[3];
            Thread t = new Thread(() =>
            {
                try
                {
                    lock (gate)
                    {
                        at[0] = watch.Elapsed.TotalMilliseconds; Volatile.Write(ref phase[0], 1);
                        OpenSession();
                        at[1] = watch.Elapsed.TotalMilliseconds; Volatile.Write(ref phase[0], 2);
                        mask = Mask(input);
                        at[2] = watch.Elapsed.TotalMilliseconds; Volatile.Write(ref phase[0], 3);
                    }
                }
                catch (Exception e) { failed = e; }
            });
            t.IsBackground = true;
            t.Priority = Priority;
            t.Start();
            if (!t.Join(TimeoutMs))
            {
                string[] where = { "waiting for another cut-out", "opening the model", "running the model", "finishing" };
                r.Reason = "the cut-out took too long (" + where[Math.Min(3, Volatile.Read(ref phase[0]))] + " after " + (int)watch.Elapsed.TotalMilliseconds + " ms)";
                return r;
            }
            r.Ms = watch.Elapsed.TotalMilliseconds;
            r.WaitMs = at[0]; r.OpenMs = at[1] - at[0]; r.RunMs = at[2] - at[1];
            if (failed != null) { r.Reason = "the cut-out failed: " + failed.Message; return r; }

            int kept = 0;
            foreach (float v in mask) if (v > 0.5f) kept++;
            r.Coverage = kept / (double)mask.Length;
            r.MainBlob = MainPiece(mask, Side);
            if (r.Coverage < 0.05) { r.Reason = "the cut-out kept almost nothing"; return r; }
            if (r.Coverage > 0.80) { r.Reason = "the cut-out kept almost everything"; return r; }
            // (2026-12-20, real Arsenal pictures) 0.6 let a ghost of a half-seen frame through (0.87); every good cut-out
            // of a frame on the stand, with the crop by height, had 0.95 or more.
            if (r.MainBlob < 0.9) { r.Reason = "the cut-out kept several separate pieces"; return r; }
            r.Picture = Apply(source, mask);
            r.Ok = true;
            return r;
        }

        // The picture at its own size with the mask (scaled up, bilinear) as its transparency.
        static Bitmap Apply(Bitmap source, float[] mask)
        {
            int w = source.Width, h = source.Height;
            Bitmap result = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(result)) g.DrawImage(source, new Rectangle(0, 0, w, h));
            BitmapData d = result.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            try
            {
                byte[] px = new byte[d.Stride * h];
                Marshal.Copy(d.Scan0, px, 0, px.Length);
                for (int y = 0; y < h; y++)
                {
                    double fy = Math.Max(0, Math.Min(Side - 1.0, (y + 0.5) * Side / h - 0.5));
                    int y0 = (int)fy, y1 = Math.Min(Side - 1, y0 + 1); double ty = fy - y0;
                    for (int x = 0; x < w; x++)
                    {
                        double fx = Math.Max(0, Math.Min(Side - 1.0, (x + 0.5) * Side / w - 0.5));
                        int x0 = (int)fx, x1 = Math.Min(Side - 1, x0 + 1); double tx = fx - x0;
                        double v = (mask[y0 * Side + x0] * (1 - tx) + mask[y0 * Side + x1] * tx) * (1 - ty)
                                 + (mask[y1 * Side + x0] * (1 - tx) + mask[y1 * Side + x1] * tx) * ty;
                        int o = y * d.Stride + x * 4 + 3;
                        px[o] = (byte)Math.Round(px[o] * Math.Max(0, Math.Min(1, v)));
                    }
                }
                Marshal.Copy(px, 0, d.Scan0, px.Length);
            }
            finally { result.UnlockBits(d); }
            return result;
        }

        // ---- for the checks ----

        // Run, while another thread counts this process's TCP connections every millisecond; most: the highest count.
        public static CutoutResult RunWatchingTcp(Bitmap source, out int most)
        {
            int seen = OwnTcpCount();
            bool done = false;
            Thread watch = new Thread(() => { while (!Volatile.Read(ref done)) { int c = OwnTcpCount(); if (c > seen) seen = c; Thread.Sleep(1); } });
            watch.IsBackground = true;
            watch.Start();
            CutoutResult r;
            try { r = Run(source); }
            finally { Volatile.Write(ref done, true); watch.Join(2000); }
            most = Math.Max(seen, OwnTcpCount());
            return r;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct MIB_TCPROW_OWNER_PID { public uint state, localAddr, localPort, remoteAddr, remotePort, owningPid; }
        [DllImport("iphlpapi.dll", SetLastError = true)]
        static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool sort, int af, int tableClass, uint reserved);

        // The TCP connections and listeners (IPv4 and IPv6) this process owns now.
        public static int OwnTcpCount()
        {
            int pid = System.Diagnostics.Process.GetCurrentProcess().Id, total = 0;
            foreach (int af in new[] { 2, 23 })
            {
                int size = 0;
                GetExtendedTcpTable(IntPtr.Zero, ref size, false, af, 5 /* TCP_TABLE_OWNER_PID_ALL */, 0);
                IntPtr buf = Marshal.AllocHGlobal(size + 4096);
                try
                {
                    size += 4096;
                    if (GetExtendedTcpTable(buf, ref size, false, af, 5, 0) != 0) throw new InvalidOperationException("GetExtendedTcpTable failed");
                    int rows = Marshal.ReadInt32(buf);
                    // IPv4 rows are 6 uints; IPv6 rows: local addr 16, scope 4, port 4, remote addr 16, scope 4, port 4, state 4, pid 4.
                    int rowSize = af == 2 ? 24 : 56, pidAt = af == 2 ? 20 : 52;
                    for (int i = 0; i < rows; i++)
                        if (Marshal.ReadInt32(buf, 4 + i * rowSize + pidAt) == pid) total++;
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
            return total;
        }

        [DllImport("advapi32.dll")]
        static extern uint EnumerateTraceGuidsEx(int infoClass, ref Guid inBuffer, int inSize, IntPtr outBuffer, int outSize, out int returned);
        public static readonly Guid TelemetryProvider = new Guid("3a26b1ff-7484-7484-7484-15261f42614d");   // "Microsoft.ML.ONNXRuntime"

        // Whether this process has the ETW provider g registered (TraceGuidQueryInfo: per-process registrations).
        // 1: yes, 0: no, -1: couldn't tell.
        public static uint LastQueryError;   // the last answer that couldn't be read (for the check's report)
        public static int ProviderRegisteredHere(Guid g)
        {
            // (2026-12-19) Another process can register the provider between the call that sizes the answer and the
            // one that reads it (the full suite runs this beside itself): the answer is asked for again, bigger, until
            // it fits. Not found (4200: no process at all has it) is a no; 4317 was taken for it before, wrongly.
            int pid = System.Diagnostics.Process.GetCurrentProcess().Id, size = 0;
            uint err = EnumerateTraceGuidsEx(1 /* TraceGuidQueryInfo */, ref g, Marshal.SizeOf(typeof(Guid)), IntPtr.Zero, 0, out size);
            if (err == 4200 /* ERROR_WMI_GUID_NOT_FOUND */ || err == 4317 /* ERROR_WMI_INSTANCE_NOT_FOUND */ || err == 1168 /* ERROR_NOT_FOUND */) return 0;
            if (err != 122 /* ERROR_INSUFFICIENT_BUFFER */ && err != 0) { LastQueryError = err; return -1; }
            if (size == 0) return 0;
            IntPtr buf = IntPtr.Zero;
            try
            {
                for (int tries = 0; ; tries++)
                {
                    int want = size + 4096;
                    buf = Marshal.AllocHGlobal(want);
                    err = EnumerateTraceGuidsEx(1, ref g, Marshal.SizeOf(typeof(Guid)), buf, want, out size);
                    if (err == 4200 || err == 4317 || err == 1168) return 0;
                    if (err == 0) { size = Math.Min(size == 0 ? want : size, want); break; }
                    Marshal.FreeHGlobal(buf); buf = IntPtr.Zero;
                    if (err != 122 || tries >= 8) { LastQueryError = err; return -1; }
                }
                // TRACE_GUID_INFO { ULONG InstanceCount; ULONG Reserved; } then per instance
                // TRACE_PROVIDER_INSTANCE_INFO { ULONG NextOffset; ULONG EnableCount; ULONG Pid; ULONG Flags; } ...
                int count = Marshal.ReadInt32(buf), at = 8;
                for (int i = 0; i < count && at + 16 <= size; i++)
                {
                    if (Marshal.ReadInt32(buf, at + 8) == pid) return 1;
                    int next = Marshal.ReadInt32(buf, at);
                    if (next == 0) break;
                    at += next;
                }
                return 0;
            }
            finally { if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf); }
        }
    }
}
