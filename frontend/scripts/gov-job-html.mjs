import { load } from "cheerio";

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const DATE = new RegExp(
  String.raw`\b(?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]20\d{2}|\d{1,2}(?:\s*(?:st|nd|rd|th))?[\s-]+(?:${MONTH})[\s,-]+20\d{2}|(?:${MONTH})[\s-]+\d{1,2}(?:st|nd|rd|th)?[\s,-]+20\d{2})\b`,
  "gi",
);

const RECRUITMENT = /\b(?:advertis(?:ement|ing)|advt\.?|recruitment|engagement|vacanc(?:y|ies)|inviting applications|applications? (?:are )?invited|hiring|walk[ -]?in|filling (?:up|of)|notification (?:for|no\.)|employment notice|notice of (?:the )?\S.*examination|direct recruitment|on deputation)\b/i;
const ADMIN_UPDATE = /\b(?:examination result|results?|answer keys?|(?:e-)?admit cards?|call letters?|syllabus|document verification|shortlist(?:ed)?|merit list|select(?:ion)? list|waiting list|cancellation|cancelled|corrigendum|addendum|extension|recruitment rules|interview schedule|exam (?:schedule|date)|certificate verification|objection|application window closed|eligibility list|provisionally (?:eligible|admitted)|admission to|doctoral fellowship scheme|promotion for the post|correction window|press release regarding)\b/i;
const END = /(?:last\s+(?:date|day)|closing\s+date|applications?\s+close[sd]?|apply\s+(?:on\s+or\s+before|by)|end\s+date|valid\s+(?:through|until))[^\d]{0,70}/i;
const START = /(?:publication date|published(?:\s+(?:on|date))?|date\s+of\s+(?:publication|upload|advertisement)|posted on|opening date|start date|advertisement dated)[^\d]{0,42}/i;
const NOTICE_LINK = /(?:\.pdf(?:[?#]|$)|\/notice\/|\/advertisement\/|\/recruitment\/[^/?]+|AdvtDetails\.aspx)/i;

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const text = (el) => clean(el.text());
export const isRecruitment = (title) => RECRUITMENT.test(title) && !ADMIN_UPDATE.test(title);

export function hasNoticeTitle(title) {
  return typeof title === "string" && /\p{L}/u.test(title) && !/^\s*(?:\{|\[\s*["{\[])/.test(title);
}

export function indianDate(value) {
  const matched = clean(value).match(DATE)?.[0];
  if (!matched) return null;
  const parts = matched.toLowerCase().replace(/(?<=\d)\s*(st|nd|rd|th)\b/g, "").split(/[\s,./-]+/);
  let [day, month, year] = parts;
  if (day.length === 4) [year, month, day] = parts;
  if (/^[a-z]/.test(day)) [month, day] = [day, month];
  const monthNumber = /^\d+$/.test(month) ? Number(month) : MONTHS.indexOf(month.slice(0, 3)) + 1;
  const date = new Date(Date.UTC(Number(year), monthNumber - 1, Number(day)));
  if (date.getUTCMonth() + 1 !== monthNumber || date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

function datesIn(value) {
  const closing = value.match(END) ?? value.match(/\bwalk[ -]?in\s+interview\s+on\s*/i);
  return {
    published: value.match(START) ? indianDate(value.slice(value.match(START).index)) : null,
    lastDate: closing ? indianDate(value.slice(closing.index)) : null,
  };
}

function noticeLink(row) {
  const anchors = row.find("a[href]").toArray();
  const best = anchors.find((anchor) => NOTICE_LINK.test(anchor.attribs.href))
    ?? anchors.find((anchor) => /(?:official notice|detailed advertisement|view details|read more)/i.test(clean(anchor.children?.map((child) => child.data).join(" "))));
  return best?.attribs.href;
}

function titleDate(title) {
  return indianDate(title.match(/(?:\bdated\b|\bdt\.?|\bdate\b|[-–])\s*([^\n]+)$/i)?.[1]);
}

function ncs($) {
  return $("table tbody tr").toArray().flatMap((row) => {
    const cells = $(row).children("td");
    const organisation = text(cells.eq(1));
    const position = text(cells.eq(2));
    if (!organisation || !position || ADMIN_UPDATE.test(position) || !/\bgovernment\b/i.test(text(cells.eq(5)))) return [];
    return [{
      title: `${position} — ${organisation}`,
      published: indianDate(text(cells.eq(3))),
      vacancies: text(cells.eq(4)),
      sourcePage: true,
    }];
  });
}

function isro($) {
  return $("tr:has(.post)").toArray().flatMap((row) => {
    const post = $(row);
    const title = text(post.find(".post"));
    if (!title || ADMIN_UPDATE.test(title)) return [];
    const link = post.find(".moreDetails button").attr("onclick")?.match(/^\s*window\.location\.href\s*=\s*['"]([^'"]+)['"]\s*;?\s*$/)?.[1];
    return [{
      title,
      link: link ?? noticeLink(post),
      published: indianDate(text(post.find(".openDate"))),
      lastDate: indianDate(text(post.find(".closeDate"))),
    }];
  });
}

function upsc($) {
  const documents = $("script").toArray().flatMap((script) => {
    const encoded = $(script).text().match(/^self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)\s*;?$/)?.[1];
    if (!encoded) return [];
    return [...JSON.parse(encoded).matchAll(/"pdfEnglishUrl":"(https:\/\/www\.upsc\.gov\.in\/uploads\/[^"]+\.pdf)"/gi)].map((match) => match[1]);
  });
  return $("tr:has(.view-doc-btn)").toArray().map((row) => {
    const notice = $(row);
    const file = notice.find(".view-doc-btn").attr("title");
    const link = documents.find((url) => url.endsWith(`/${file}`));
    return {
      title: text(notice.children("td").eq(0)),
      link,
      published: indianDate(text(notice.children("td").eq(1))),
      sourcePage: !link,
    };
  });
}

function ibps($) {
  return $("a[href]").toArray().flatMap((anchor) => {
    const link = $(anchor).attr("href");
    if (!/^https:\/\/ibpsreg\.ibps\.in\//i.test(link)) return [];
    const label = text($(anchor));
    const dates = label.match(DATE);
    if (dates?.length !== 2) return [];
    const title = clean(label.slice(0, label.lastIndexOf(dates[0])));
    const published = indianDate(dates[0]);
    const lastDate = indianDate(dates[1]);
    return title && !ADMIN_UPDATE.test(title) && published && lastDate && lastDate >= published
      ? [{ title, link, published, lastDate }]
      : [];
  });
}

function ojas($) {
  return $("#Job_Advt1_rowScrollingNw a[href*='AdvtDetails.aspx']").toArray().map((anchor) => {
    const label = text($(anchor));
    return {
      title: label.replace(/\s*\([^()]*\)\s*$/, "").trim(),
      link: $(anchor).attr("href"),
      lastDate: indianDate(label.match(/\([^()]*\)\s*$/)?.[0]),
    };
  });
}

function tableNotices($, source) {
  const config = source.html?.table ?? {};
  return $("table").toArray().flatMap((table) => {
    const rows = $(table).find("tr").filter((_, row) => $(row).closest("table")[0] === table);
    const headers = rows.first().children("th").toArray().map((cell) => text($(cell)));
    const titleColumn = config.title ?? headers.findIndex((label) => /^(?:title|post(?: name)?|name of (?:the )?post(?: and services)?|particulars|subject(?: \/ details)?|description|notice title|advertisement|recruitment details|examination name)$/i.test(label));
    const publishedColumn = config.published ?? headers.findIndex((label) => /(?:upload|publish|publication|post(?:ing|ed)|open(?:ing)?|start).*(?:date|on)|date of (?:publication|advertisement|notification|issue)|^start$/i.test(label));
    const lastColumn = config.lastDate ?? headers.findIndex((label) => /\b(?:last|clos(?:e|ing)|end|deadline|valid through)\b/i.test(label));
    return rows.toArray().flatMap((el) => {
      const row = $(el);
      const cells = row.children("td");
      const lead = config.titleSelector ? text(row.find(config.titleSelector).first()) : titleColumn < 0
        ? cells.toArray().map((cell) => text($(cell))).find(isRecruitment)
        : text(cells.eq(titleColumn));
      if (!hasNoticeTitle(lead) || ADMIN_UPDATE.test(lead) || (!isRecruitment(lead) && lastColumn < 0)) return [];
      const link = (config.link ? row.find(config.link).first().attr("href") : null)
        || (source.html?.tableTitleLink && titleColumn >= 0 ? cells.eq(titleColumn).find("a[href]").first().attr("href") : null)
        || noticeLink(row);
      if (!link) return [];
      const { published, lastDate } = datesIn(text(row));
      return [{
        title: clean(lead.replace(/\s*-?\s*PDF size:.*$/i, "")),
        link,
        published: (publishedColumn >= 0 && indianDate(text(cells.eq(publishedColumn)))) || published || titleDate(lead),
        lastDate: (lastColumn >= 0 && indianDate(text(cells.eq(lastColumn)))) || lastDate,
      }];
    });
  });
}

function linkedNotices($) {
  return $("main a[href], [role='main'] a[href], #content a[href], article a[href], .views-row a[href], .notification-view a[href]").toArray().flatMap((anchor) => {
    const link = $(anchor).attr("href");
    const row = $(anchor).parents(".views-row, .notification-view, article").first();
    const context = row.length ? row : $(anchor).closest("li, tr");
    const title = text($(anchor));
    const label = isRecruitment(title) ? title : text(context.find("h2, h3, h4, .views-field-title, .tab-title").first());
    if (!isRecruitment(label) || !NOTICE_LINK.test(link)) return [];
    const dateText = context.find(".views-field, .tab-title, time, .date").toArray().map((el) => text($(el))).join(" ");
    const { published, lastDate } = datesIn(dateText || text(context) || label);
    return [{ title: clean(label.replace(/\s*-?\s*PDF size:.*$/i, "")), link, published: published || titleDate(label), lastDate }];
  });
}

function cardNotices($, config) {
  return $(config.selector).toArray().flatMap((card) => {
    const row = $(card);
    const anchor = config.link ? row.find(config.link).first() : row;
    const title = text(config.title ? row.find(config.title).first() : anchor);
    const link = anchor.attr("href");
    if (!link || !title || ADMIN_UPDATE.test(title)) return [];
    const { published, lastDate } = datesIn(text(row));
    return [{
      title,
      link,
      published: (config.published && indianDate(text(row.find(config.published)))) || published || titleDate(title),
      lastDate: (config.lastDate && indianDate(text(row.find(config.lastDate)))) || lastDate,
    }];
  });
}

const LAYOUTS = { ncs, isro, upsc, ibps, ojas };

export function parseHtml(body, source) {
  const $ = load(body);
  const layout = LAYOUTS[source.html?.layout];
  if (layout) return layout($);
  if (source.html?.cards) return cardNotices($, source.html.cards);
  if (source.html?.table) return tableNotices($, source);
  return [...tableNotices($, source), ...linkedNotices($)];
}
