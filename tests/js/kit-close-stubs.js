// Stand-ins for Mitra's kit window tests (kit-close.tests.js): app/js/friends-you.js loads after this with a made-up
// identity and no social.js, no crypto, no files and no helper. Nothing here reads or writes a real social folder.
'use strict';
window.social = window.social || { vault: null, me: {}, contacts: { v: 1, list: [] } };
window.kitStub = { saved: [], done: 0, code: null };
window.socialPending = () => !!(social.vault && social.vault.rec);
window.socialNewCode = () => {
  const bytes = new Uint8Array(20); for (let i = 0; i < 20; i++) bytes[i] = (i * 37 + 11) & 255;   // a fixed made-up code
  kitStub.code = { bytes, text: PantheonSocialCodes.recoveryCodeText(bytes) };
  return kitStub.code;
};
window.socialKitBody = () => ({ madeUp: true });
window.socialKitText = async () => '{"madeUp":true}';
window.socialKitDone = async () => { kitStub.done++; };
window.friendsSaveBlob = async (blob, name) => { kitStub.saved.push(name); return 'downloaded'; };
