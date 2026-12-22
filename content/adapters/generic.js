// The fallback adapter: best effort on standard form fields on any page.
// To add a platform, copy this file, change the id and matches(), and override
// only what that platform does differently. See the README.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  JAH.adapters = JAH.adapters || {};

  JAH.adapters.generic = {
    id: "generic",
    name: "Experimental generic filler",
    experimental: true,
    fallback: true, // used only when no other adapter matches

    matches() {
      return true;
    },
    findFields(document) {
      return JAH.dom.findFields(document);
    },
    // value is text, or a file object ({ name, size, mimeType, bytes }) for upload boxes
    fill(field, value) {
      return JAH.dom.fillField(field, value);
    },
    verify(field, value) {
      return JAH.dom.verifyField(field, value);
    },
    getJobInfo() {
      // Nothing site-specific; the engine adds the page's JobPosting description if it has one.
      return { company: "", title: "" };
    },
  };
})();
