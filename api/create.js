export default async function handler(req, res) {
  // CORS(노션 embed/webview 등에서 호출될 때 대비)
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST 요청만 지원합니다." });
  }

  try {
    const { query } = req.body || {};
    if (!query || typeof query !== "string") {
      return res.status(400).json({ error: "query(검색어)가 필요합니다." });
    }

    const ALADIN_KEY = process.env.ALADIN_KEY;
    const NOTION_TOKEN = process.env.NOTION_TOKEN;
    const DATABASE_ID = process.env.DATABASE_ID;

    if (!ALADIN_KEY) return res.status(500).json({ error: "ALADIN_KEY 환경변수가 없습니다." });
    if (!NOTION_TOKEN) return res.status(500).json({ error: "NOTION_TOKEN 환경변수가 없습니다." });
    if (!DATABASE_ID) return res.status(500).json({ error: "DATABASE_ID 환경변수가 없습니다." });

    // 1) 알라딘에서 책 검색 (Title 기준, 1개만)
    const aladinUrl =
      "https://www.aladin.co.kr/ttb/api/ItemSearch.aspx" +
      `?ttbkey=${encodeURIComponent(ALADIN_KEY)}` +
      `&Query=${encodeURIComponent(query)}` +
      `&QueryType=Title` +
      `&MaxResults=1` +
      `&start=1` +
      `&SearchTarget=Book` +
      `&output=js` +
      `&Version=20131101`;

    const aladinRes = await fetch(aladinUrl);
    if (!aladinRes.ok) {
      return res.status(502).json({ error: `알라딘 API 호출 실패 (HTTP ${aladinRes.status})` });
    }

    const aladinData = await aladinRes.json();
    const item = aladinData?.item?.[0];

    if (!item) {
      return res.status(404).json({ error: "알라딘에서 책을 찾지 못했습니다." });
    }

    const title = item.title || "";
    const author = item.author || "";
    const cover = item.cover || "";
    const link = item.link || "";

    // 2) 노션 DB에 페이지 생성
    const notionPayload = {
      parent: { database_id: DATABASE_ID },
      properties: {
        // DB의 이름 속성이 "Title"인 경우
        Title: {
          title: [{ text: { content: title || query } }]
        },

        // ✅ Cover 속성이 "파일과 미디어" 타입일 때는 files로 넣어야 함
        Cover: {
          files: cover
            ? [{ name: "cover", external: { url: cover } }]
            : []
        },

        Author: { rich_text: [{ text: { content: author } }] },
        Link: { url: link || null }
      }
    };

    const notionRes = await fetch("https://api.notion.com/v1/pages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${NOTION_TOKEN}`,
        "Content-Type": "application/json",
        "Notion-Version": "2022-06-28"
      },
      body: JSON.stringify(notionPayload)
    });

    const notionData = await notionRes.json();

    if (!notionRes.ok) {
      return res.status(502).json({
        error: "노션 페이지 생성 실패",
        detail: notionData
      });
    }

    return res.status(200).json({
      title,
      author,
      cover,
      link,
      notion_page_id: notionData.id,
      notion_url: notionData.url
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || String(err) });
  }
}