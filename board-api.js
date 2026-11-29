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

  function normalizeNewPost(post) {
    if (!post || typeof post !== "object") throw new Error("저장할 내용이 비어 있습니다.");
    return {
      meeting_date: checkDate(post.meeting_date),
      attendance: toText(post.attendance, "출석인원", false),
      content: toText(post.content, "모임 내용", true)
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
      else if (col === "content") out[col] = toText(patch[col], "모임 내용", true);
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
    deletePost: guard(deletePost)
  };
})(typeof window !== "undefined" ? window : this);
