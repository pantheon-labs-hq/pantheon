// For the tests on Linux only (tools/test-cloud.sh vendor). Windows' chakra.dll, which helper/PantheonJs.cs calls, has
// one call that ChakraCore for Linux leaves out: JsRunScript with wide strings. It is made here from the calls that are
// there; built as a library named chakra.dll beside ChakraCore, it lets the helper's own code run its engine files in
// the same JavaScript engine family as on Windows. Never shipped.
#include <cstddef>
#include <cstdint>
typedef void *Ref;
extern "C" {
int JsRun(Ref script, size_t context, Ref url, int attributes, Ref *result);
int JsCreateStringUtf16(const uint16_t *text, size_t length, Ref *value);
static size_t length_of(const uint16_t *s) { size_t n = 0; while (s[n]) n++; return n; }
int JsRunScript(const uint16_t *script, size_t context, const uint16_t *url, Ref *result) {
    Ref a, b;
    int e = JsCreateStringUtf16(script, length_of(script), &a);
    if (!e) e = JsCreateStringUtf16(url, length_of(url), &b);
    return e ? e : JsRun(a, context, b, 0, result);
}
}
