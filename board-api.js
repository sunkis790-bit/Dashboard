/* ─────────────────────────────────────────────
   모임방 게시판 — Supabase 연결 모듈 (meeting_posts)

   URL·key·로그인 토큰은 화면 코드(app.js)가 넘겨 줍니다.
   이 파일 자체에는 비밀 값을 적지 않습니다.

   테이블: public.meeting_posts
      id (uuid, PK) · user_id (uuid, 기본 auth.uid())
      meeting_date (date) · attendance (text) · content (text)
      created_at / updated_at (timestamptz)

   행은 RLS로 보호됩니다. 로그인한 사용자는 자기 user_id의 행만 읽고 쓸 수 있습니다.
   ───────────────────────────────────────────── */
(function (global) {
  "use strict";

  var TABLE = "meeting_posts";
  var COLUMNS = ["meeting_date", "attendance", "content"];

  var state = { url: "", key: "", token: "" };

  /* ── 연결 정보 ── */

  function normalizeUrl(value) {
    if (typeof value !== "string") return "";
    var raw = value.trim();
    if (!raw) return "";
    raw = raw.replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
    if (!/^https:\/\//i.test(raw)) return "";
    if (typeof global.URL === "function") {
      var u;
      try { u = new global.URL(raw); } catch (e) { return ""; }
      if (u.protocol !== "https:" || !u.hostname) return "";
      return u.origin;
    }
    if (!/^https:\/\/[^\s/?#]+$/i.test(raw)) return "";
    return raw;
  }

  function configure(options) {
    if (!options || typeof options !== "object") {
      throw new Error("configure에는 { url, key } 객체가 필요합니다.");
    }
    var url = normalizeUrl(options.url);
    var key = typeof options.key === "string" ? options.key.trim() : "";
    if (!url) throw new Error("Supabase URL이 올바르지 않습니다.");
    if (!key) throw new Error("Supabase key가 비어 있습니다.");
    state.url = url;
    state.key = key;
    return { url: url, key: key };
  }

  function setAccessToken(token) {
    state.token = typeof token === "string" ? token.trim() : "";
  }

  function isReady() {
    return !!(state.url && state.key && state.token);
  }

  /* ── REST 요청 ── */

  function request(method, query, body) {
    if (!state.url || !state.key) {
      return Promise.reject(new Error("Supabase 연결 정보가 없습니다."));
    }
    if (!state.token) {
      return Promise.reject(new Error("로그인이 필요합니다."));
    }
    var url = state.url + "/rest/v1/" + TABLE + (query ? "?" + query : "");
    var headers = {
      apikey: state.key,
      Authorization: "Bearer " + state.token,
      Accept: "application/json"
    };
    var init = { method: method, headers: headers, mode: "cors", cache: "no-store" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (method !== "GET") headers.Prefer = "return=representation";

    var sent;
    try {
      sent = Promise.resolve(global.fetch(url, init));
    } catch (e) {
      return Promise.reject(new Error("Supabase에 연결하지 못했습니다. 네트워크를 확인해 주세요."));
    }

    return sent.then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = text; }
        }
        if (!res.ok) {
          var msg = (data && (data.message || data.details || data.hint || data.error_description || data.error)) ||
                    (typeof data === "string" && data) || res.statusText || "알 수 없는 오류";
          var err = new Error("Supabase 요청 실패 (" + res.status + "): " + msg);
          err.status = res.status;
          err.detail = data;
          throw err;
        }
        return data;
      });
    }, function () {
      throw new Error("Supabase에 연결하지 못했습니다. 네트워크를 확인해 주세요.");
    });
  }

  /* ── 서식 HTML 정리(allowlist) ──
     글 내용은 서식 있는 HTML로 저장됩니다. 저장 전과 화면에 그리기 전에
     모두 이 함수를 거쳐, 허용한 태그·스타일만 남기고 나머지는 버립니다.
       · 허용 태그: b, strong, i, em, u, s, ul, ol, li, p, div, br, span, font
       · 허용 스타일: font-family, font-size, color, font-weight, font-style, text-decoration
       · script/style/iframe/img/form 같은 위험·불필요 태그는 내용까지 버리고,
         그 밖의 모르는 태그는 글자만 남기고 태그를 벗깁니다. 속성은 style만 남깁니다. */
  var HTML_ALLOWED = {
    B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, UL: 1, OL: 1, LI: 1,
    P: 1, DIV: 1, BR: 1, SPAN: 1, FONT: 1
  };
  var HTML_DROP = {
    SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, APPLET: 1, SVG: 1, MATH: 1,
    TEMPLATE: 1, NOSCRIPT: 1, LINK: 1, META: 1, TITLE: 1, HEAD: 1, BASE: 1,
    IMG: 1, VIDEO: 1, AUDIO: 1, SOURCE: 1, TRACK: 1, CANVAS: 1,
    FORM: 1, INPUT: 1, BUTTON: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1, LABEL: 1,
    TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TD: 1, TH: 1
  };
  var STYLE_ALLOWED = {
    "font-family": 1, "font-size": 1, color: 1,
    "font-weight": 1, "font-style": 1, "text-decoration": 1
  };
  var FONT_SIZE_KEYWORDS = {
    "xx-small": 10, "x-small": 11, small: 13, medium: 15, large: 18,
    "x-large": 22, "xx-large": 26, "xxx-large": 30
  };
  var HTML_SIZE_MAP = { 1: "11px", 2: "13px", 3: "15px", 4: "18px", 5: "20px", 6: "22px", 7: "22px" };
  var MAX_HTML = 100000;

  function cleanColor(value) {
    var s = String(value == null ? "" : value).trim().slice(0, 40);
    if (!s) return "";
    if (/^#[0-9a-f]{3,8}$/i.test(s)) return s.toLowerCase();
    var m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i.exec(s);
    if (m) {
      var r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
      if (r > 255 || g > 255 || b > 255) return "";
      return "rgb(" + r + ", " + g + ", " + b + ")";
    }
    if (/^[a-z]{3,20}$/i.test(s)) return s.toLowerCase();
    return "";
  }

  function cleanStyleValue(prop, value) {
    var v = String(value == null ? "" : value).trim().slice(0, 160);
    if (!v) return "";
    if (prop === "font-family") {
      return /^[A-Za-z0-9 _,'\"\-\uAC00-\uD7A3]{1,160}$/.test(v) ? v : "";
    }
    if (prop === "font-size") {
      var m = /^(\d{1,2}(?:\.\d)?)px$/i.exec(v);
      if (m) {
        var px = Number(m[1]);
        if (!(px >= 8 && px <= 40)) return "";
        return (Math.round(px * 10) / 10) + "px";
      }
      var kw = FONT_SIZE_KEYWORDS[v.toLowerCase()];
      return kw ? kw + "px" : "";
    }
    if (prop === "color") return cleanColor(v);
    if (prop === "font-weight") {
      if (/^(normal|bold|bolder|lighter)$/i.test(v)) return v.toLowerCase();
      var w = parseInt(v, 10);
      return (w >= 100 && w <= 900 && w % 100 === 0) ? String(w) : "";
    }
    if (prop === "font-style") {
      return /^(normal|italic|oblique)$/i.test(v) ? v.toLowerCase() : "";
    }
    if (prop === "text-decoration") {
      var t = v.toLowerCase().replace(/\s+/g, " ");
      return /^(none|underline|line-through|underline line-through|line-through underline)$/.test(t) ? t : "";
    }
    return "";
  }

  /* 브라우저가 이해한 선언만 읽고, 허용한 속성만 다시 적습니다.
     (알 수 없는 값·따옴표 밖으로 나가는 값·on* 같은 것은 여기서 떨어집니다) */
  function cleanStyle(value) {
    var raw = String(value == null ? "" : value);
    if (!raw.trim()) return "";
    var probe = null;
    try {
      probe = document.createElement("div");
      probe.setAttribute("style", raw);
    } catch (e) { return ""; }
    if (!probe || !probe.style) return "";
    var out = [];
    var st = probe.style;
    for (var i = 0; i < st.length; i++) {
      var prop = st[i];
      if (!STYLE_ALLOWED[prop]) continue;
      var clean = cleanStyleValue(prop, st.getPropertyValue(prop));
      if (clean) out.push(prop + ": " + clean);
    }
    return out.join("; ");
  }

  function safeCopy(from, to, depth) {
    var kids = from.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      if (node.nodeType === 3) {
        to.appendChild(document.createTextNode(String(node.nodeValue || "")));
        continue;
      }
      if (node.nodeType !== 1) continue;
      var tag = String(node.nodeName || "").toUpperCase();
      if (HTML_DROP[tag]) continue;
      if (!HTML_ALLOWED[tag] || depth >= 24) { safeCopy(node, to, depth + 1); continue; }
      if (tag === "BR") { to.appendChild(document.createElement("br")); continue; }
      if (tag === "FONT") {
        /* 예전 브라우저·다른 곳에서 붙여 넣은 <font>는 span + style로 바꿉니다. */
        var span = document.createElement("span");
        var decl = [];
        var color = cleanColor(node.getAttribute("color") || "");
        if (color) decl.push("color: " + color);
        var face = String(node.getAttribute("face") || "");
        if (face && /^[A-Za-z0-9 _,'\"\-\uAC00-\uD7A3]{1,160}$/.test(face)) decl.push("font-family: " + face);
        var size = String(node.getAttribute("size") || "");
        if (HTML_SIZE_MAP[size]) decl.push("font-size: " + HTML_SIZE_MAP[size]);
        var fontStyle = cleanStyle(node.getAttribute("style") || "");
        if (fontStyle) decl.push(fontStyle);
        if (decl.length) span.setAttribute("style", decl.join("; "));
        safeCopy(node, span, depth + 1);
        to.appendChild(span);
        continue;
      }
      var el = document.createElement(tag.toLowerCase());
      var style = cleanStyle(node.getAttribute("style") || "");
      if (style) el.setAttribute("style", style);
      safeCopy(node, el, depth + 1);
      to.appendChild(el);
    }
  }

  function sanitizeHtml(html) {
    var src = String(html == null ? "" : html).slice(0, MAX_HTML);
    if (!src.trim()) return "";
    if (typeof DOMParser !== "function" || typeof document === "undefined") return "";
    var parsed = null;
    try { parsed = new DOMParser().parseFromString(src, "text/html"); } catch (e) { return ""; }
    if (!parsed || !parsed.body) return "";
    var out = document.createElement("div");
    safeCopy(parsed.body, out, 0);
    return out.innerHTML.replace(/^\s+|\s+$/g, "");
  }

  /* 예전 글은 줄바꿈(\n)만 있는 일반 텍스트입니다. */
  var HTML_HINT = /<\/?(?:b|strong|i|em|u|s|ul|ol|li|p|div|br|span|font)\b[^>]*>/i;

  function escText(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function contentIsHtml(content) {
    return HTML_HINT.test(String(content == null ? "" : content));
  }

  function contentToHtml(content) {
    var raw = String(content == null ? "" : content);
    if (!raw.trim()) return "";
    if (contentIsHtml(raw)) return sanitizeHtml(raw);
    return escText(raw.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
  }

  /* ── 값 검사 ── */

  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function toText(value, label, required) {
    if (value === undefined || value === null) {
      if (required) throw new Error(label + "이(가) 비어 있습니다.");
      return "";
    }
    if (typeof value !== "string" && typeof value !== "number") {
      throw new Error(label + "은(는) 글자여야 합니다.");
    }
    /* 줄바꿈은 그대로 두고, 앞뒤 공백만 정리합니다. */
    var s = String(value).replace(/^\s+|\s+$/g, "");
    if (required && !s) throw new Error(label + "이(가) 비어 있습니다.");
    return s;
  }

  function checkDate(value) {
    var s = toText(value, "모임 날짜", true);
    if (!DATE_RE.test(s)) throw new Error("모임 날짜는 2026-11-26 같은 형식이어야 합니다.");
    return s;
  }

  /* 저장 직전 한 번 더 정리합니다. (일반 텍스트로 들어와도 안전한 HTML로 맞춥니다) */
  function contentField(value) {
    var raw = toText(value, "모임 내용", true);
    var clean = contentIsHtml(raw) ? sanitizeHtml(raw) : contentToHtml(raw);
    if (!clean) throw new Error("모임 내용이(가) 비어 있습니다.");
    return clean;
  }

  function normalizeNewPost(post) {
    if (!post || typeof post !== "object") throw new Error("저장할 내용이 비어 있습니다.");
    return {
      meeting_date: checkDate(post.meeting_date),
      attendance: toText(post.attendance, "출석인원", false),
      content: contentField(post.content)
    };
  }

  function normalizePatch(patch) {
    if (!patch || typeof patch !== "object") throw new Error("고칠 내용이 비어 있습니다.");
    var out = {};
    var used = false;
    COLUMNS.forEach(function (col) {
      if (patch[col] === undefined) return;
      used = true;
      if (col === "meeting_date") out[col] = checkDate(patch[col]);
      else if (col === "content") out[col] = contentField(patch[col]);
      else out[col] = toText(patch[col], "출석인원", false);
    });
    if (!used) throw new Error("고칠 항목이 없습니다.");
    out.updated_at = new Date().toISOString();
    return out;
  }

  function checkId(id) {
    return toText(id, "id", true);
  }

  /* ── 공개 API ── */

  function listPosts(options) {
    var o = options || {};
    var p = new URLSearchParams();
    p.set("select", "*");
    p.set("order", o.order || "meeting_date.desc,created_at.desc");
    if (typeof o.limit === "number" && o.limit >= 0) p.set("limit", String(o.limit));
    return request("GET", p.toString()).then(function (rows) {
      return Array.isArray(rows) ? rows : [];
    });
  }

  function createPost(post) {
    var body = normalizeNewPost(post);
    return request("POST", "select=*", body).then(function (rows) {
      return Array.isArray(rows) ? rows[0] || null : rows;
    });
  }

  function updatePost(id, patch) {
    var key = checkId(id);
    var body = normalizePatch(patch);
    var query = "id=eq." + encodeURIComponent(key) + "&select=*";
    return request("PATCH", query, body).then(function (rows) {
      return Array.isArray(rows) ? rows[0] || null : rows;
    });
  }

  function deletePost(id) {
    var key = checkId(id);
    var query = "id=eq." + encodeURIComponent(key) + "&select=*";
    return request("DELETE", query).then(function (rows) {
      return Array.isArray(rows) ? rows[0] || null : rows;
    });
  }

  function guard(fn) {
    return function () {
      try {
        return Promise.resolve(fn.apply(null, arguments));
      } catch (e) {
        return Promise.reject(e);
      }
    };
  }

  global.BoardAPI = {
    table: TABLE,
    configure: configure,
    setAccessToken: function (token) { setAccessToken(token); },
    isReady: isReady,
    listPosts: guard(listPosts),
    createPost: guard(createPost),
    updatePost: guard(updatePost),
    deletePost: guard(deletePost),
    /* 화면 코드가 저장 전·그리기 전에 함께 쓰는 서식 정리 도구 */
    sanitizeHtml: function (html) { try { return sanitizeHtml(html); } catch (e) { return ""; } },
    contentToHtml: function (content) { try { return contentToHtml(content); } catch (e) { return escText(content); } },
    contentIsHtml: contentIsHtml
  };
})(typeof window !== "undefined" ? window : this);
