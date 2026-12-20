// Pantheon account event log helper, compiled at run time by the helper (Add-Type, helper/Pantheon.Events.psm1).
// Turns a value made in PowerShell into plain data JavaScriptSerializer writes as it is: a value a PowerShell function
// gave back comes wrapped (PSObject) and an object read with ConvertFrom-Json is a PSCustomObject; both become what they
// hold (a dictionary for an object), lists become arrays, a number that is not finite becomes null, and anything else
// its text. Done in PowerShell it took about a millisecond an event (3,000 missions: 3 s). Depth held to 12. No file or
// network access: it is given the value.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Management.Automation;

namespace Pantheon
{
    public static class EventPlain
    {
        public static object Of(object value) { return Of(value, 0); }

        static object Of(object value, int depth)
        {
            if (value == null) return null;
            PSObject ps = value as PSObject;
            if (ps != null)
            {
                object b = ps.BaseObject;
                if (b is PSCustomObject)
                {
                    if (depth >= 12) return null;
                    var o = new Dictionary<string, object>();
                    foreach (PSPropertyInfo p in ps.Properties) { object pv = null; try { pv = p.Value; } catch (Exception) { pv = null; } o[p.Name] = Of(pv, depth + 1); }
                    return o;
                }
                value = b;
            }
            if (value is string || value is bool || value is int || value is long || value is short || value is byte || value is decimal) return value;
            if (value is double) { double d = (double)value; return (double.IsNaN(d) || double.IsInfinity(d)) ? null : (object)d; }
            if (value is float) { float f = (float)value; return (float.IsNaN(f) || float.IsInfinity(f)) ? null : (object)(double)f; }
            if (value is ValueType) return value.ToString();
            if (depth >= 12) return null;
            IDictionary dict = value as IDictionary;
            if (dict != null)
            {
                var o = new Dictionary<string, object>();
                foreach (DictionaryEntry e in dict) o[Convert.ToString(e.Key)] = Of(e.Value, depth + 1);
                return o;
            }
            IEnumerable list = value as IEnumerable;
            if (list != null)
            {
                var a = new List<object>();
                foreach (object x in list) a.Add(Of(x, depth + 1));
                return a.ToArray();
            }
            return value.ToString();
        }
    }
}
