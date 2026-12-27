// Pantheon's JavaScript runner, compiled at run time by the helper (Add-Type), like PantheonLzma.cs.
// It runs Pantheon's own engine files (app/js/engine/*.js) in Windows' built-in JavaScript engine (chakra.dll,
// part of Windows 10 and 11), so the helper uses the very same rules as the page (R143: phone alerts while the
// page is closed). Nothing is downloaded or started: each call makes a fresh engine, runs the given scripts in
// order, returns the last one's value as a string and throws the engine away (Session keeps one open for a reader
// that calls many times a minute). The scripts get no file, network
// or system access: the engine has only the JavaScript language and whatever strings the caller hands it.
using System;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public static class Js
    {
        [DllImport("chakra.dll")] static extern int JsCreateRuntime(int attributes, IntPtr threadService, out IntPtr runtime);
        [DllImport("chakra.dll")] static extern int JsSetRuntimeMemoryLimit(IntPtr runtime, UIntPtr memoryLimit);
        [DllImport("chakra.dll")] static extern int JsCreateContext(IntPtr runtime, out IntPtr context);
        [DllImport("chakra.dll")] static extern int JsSetCurrentContext(IntPtr context);
        [DllImport("chakra.dll")] static extern int JsDisposeRuntime(IntPtr runtime);
        [DllImport("chakra.dll", CharSet = CharSet.Unicode)] static extern int JsRunScript(string script, UIntPtr sourceContext, string sourceUrl, out IntPtr result);
        [DllImport("chakra.dll")] static extern int JsConvertValueToString(IntPtr value, out IntPtr str);
        [DllImport("chakra.dll")] static extern int JsStringToPointer(IntPtr value, out IntPtr buffer, out UIntPtr length);
        [DllImport("chakra.dll")] static extern int JsGetGlobalObject(out IntPtr global);
        [DllImport("chakra.dll", CharSet = CharSet.Unicode)] static extern int JsGetPropertyIdFromName(string name, out IntPtr propertyId);
        [DllImport("chakra.dll", CharSet = CharSet.Unicode)] static extern int JsPointerToString(string value, UIntPtr length, out IntPtr result);
        [DllImport("chakra.dll")] static extern int JsSetProperty(IntPtr obj, IntPtr propertyId, IntPtr value, bool useStrictRules);
        [DllImport("chakra.dll")] static extern int JsGetAndClearException(out IntPtr exception);
        [DllImport("chakra.dll")] static extern int JsAddRef(IntPtr reference, out uint count);

        const int ScriptException = 0x30001;
        const int ScriptCompile = 0x30002;

        static string Text(IntPtr value)
        {
            IntPtr s, buffer; UIntPtr length;
            if (JsConvertValueToString(value, out s) != 0) return "";
            if (JsStringToPointer(s, out buffer, out length) != 0) return "";
            return Marshal.PtrToStringUni(buffer, (int)length.ToUInt32());
        }

        static void Check(int code, string what)
        {
            if (code == 0) return;
            string detail = "";
            if (code == ScriptException || code == ScriptCompile)
            {
                IntPtr ex;
                if (JsGetAndClearException(out ex) == 0) detail = ": " + Text(ex);
            }
            throw new InvalidOperationException(what + " failed (JavaScript engine code 0x" + code.ToString("x") + ")" + detail);
        }

        // names[i] becomes a global string variable holding values[i] (big JSON goes in this way, then JSON.parse).
        // scripts run in order; names[] of scriptNames are shown in error messages. maxMegabytes caps the engine's memory.
        public static string Run(string[] scripts, string[] scriptNames, string[] names, string[] values, int maxMegabytes)
        {
            IntPtr runtime, context, result = IntPtr.Zero;
            Check(JsCreateRuntime(0, IntPtr.Zero, out runtime), "Starting the engine");
            try
            {
                if (maxMegabytes > 0) JsSetRuntimeMemoryLimit(runtime, new UIntPtr((ulong)maxMegabytes * 1024UL * 1024UL));
                Check(JsCreateContext(runtime, out context), "Making a context");
                Check(JsSetCurrentContext(context), "Entering the context");
                IntPtr global;
                Check(JsGetGlobalObject(out global), "Reading the global object");
                for (int i = 0; names != null && i < names.Length; i++)
                {
                    IntPtr id, value;
                    string v = values[i] ?? "";
                    Check(JsGetPropertyIdFromName(names[i], out id), "Naming " + names[i]);
                    Check(JsPointerToString(v, new UIntPtr((uint)v.Length), out value), "Passing " + names[i]);
                    Check(JsSetProperty(global, id, value, true), "Setting " + names[i]);
                }
                for (int i = 0; i < scripts.Length; i++)
                {
                    string name = (scriptNames != null && i < scriptNames.Length) ? scriptNames[i] : ("script " + i);
                    Check(JsRunScript(scripts[i], new UIntPtr((uint)(i + 1)), name, out result), "Running " + name);
                }
                return result == IntPtr.Zero ? "" : Text(result);
            }
            finally
            {
                JsSetCurrentContext(IntPtr.Zero);
                JsDisposeRuntime(runtime);
            }
        }

        // (2026-12-25) An engine kept open for many calls: the scripts and any big tables are loaded once and stay, so a
        // reader's call costs its own work only. The same engine and the same limits as Run: no file, network or system
        // access. One call at a time (locked); any thread. The caller disposes it (or its memory stays).
        public sealed class Session : IDisposable
        {
            readonly object gate = new object();
            IntPtr runtime = IntPtr.Zero, context = IntPtr.Zero;
            uint sources = 0;

            public Session(int maxMegabytes)
            {
                Check(JsCreateRuntime(0, IntPtr.Zero, out runtime), "Starting the engine");
                try
                {
                    if (maxMegabytes > 0) JsSetRuntimeMemoryLimit(runtime, new UIntPtr((ulong)maxMegabytes * 1024UL * 1024UL));
                    Check(JsCreateContext(runtime, out context), "Making a context");
                    uint count; Check(JsAddRef(context, out count), "Keeping the context");   // nothing else holds it between calls
                }
                catch { Dispose(); throw; }
            }

            // Sets the globals (strings, as in Run), runs one script and gives its value as a string.
            public string Call(string script, string scriptName, string[] names, string[] values)
            {
                lock (gate)
                {
                    if (runtime == IntPtr.Zero) throw new ObjectDisposedException("Pantheon.Js.Session");
                    Check(JsSetCurrentContext(context), "Entering the context");
                    try
                    {
                        IntPtr global, result;
                        Check(JsGetGlobalObject(out global), "Reading the global object");
                        for (int i = 0; names != null && i < names.Length; i++)
                        {
                            IntPtr id, value; string v = values[i] ?? "";
                            Check(JsGetPropertyIdFromName(names[i], out id), "Naming " + names[i]);
                            Check(JsPointerToString(v, new UIntPtr((uint)v.Length), out value), "Passing " + names[i]);
                            Check(JsSetProperty(global, id, value, true), "Setting " + names[i]);
                        }
                        Check(JsRunScript(script, new UIntPtr(++sources), scriptName ?? "script", out result), "Running " + scriptName);
                        return result == IntPtr.Zero ? "" : Text(result);
                    }
                    finally { JsSetCurrentContext(IntPtr.Zero); }
                }
            }

            public void Dispose()
            {
                lock (gate)
                {
                    if (runtime != IntPtr.Zero) JsDisposeRuntime(runtime);
                    runtime = IntPtr.Zero; context = IntPtr.Zero;
                }
            }
        }
    }
}
