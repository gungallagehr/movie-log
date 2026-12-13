import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { marked } from "marked";

const docs = [
  { md: "docs/plan.md", html: "plan.html", title: "기획서" },
  { md: "docs/requirements.md", html: "requirements.html", title: "요구사항 정의서" },
  { md: "docs/todo.md", html: "todo.html", title: "To-Do List" },
];

const style = `
body { max-width: 880px; margin: 0 auto; padding: 24px 16px; font-family: "Malgun Gothic", sans-serif; line-height: 1.7; color: #222; }
nav { padding: 12px 0; border-bottom: 2px solid #1f3864; margin-bottom: 24px; }
nav a { margin-right: 16px; color: #1f3864; font-weight: bold; text-decoration: none; }
h1, h2 { color: #1f3864; }
table { border-collapse: collapse; width: 100%; display: block; overflow-x: auto; }
th, td { border: 1px solid #ccc; padding: 6px 10px; }
th { background: #eef2fa; }
code { background: #f2f2f2; padding: 2px 4px; }`;

const page = (title, body) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${style}</style>
</head>
<body>
<nav><a href="index.html">홈</a>${docs.map((d) => `<a href="${d.html}">${d.title}</a>`).join("")}</nav>
${body}
</body>
</html>`;

mkdirSync("site", { recursive: true });

for (const d of docs) {
  // 숫자 사이의 물결표(~)가 취소선으로 바뀌는 것을 막는다
  const md = readFileSync(d.md, "utf-8").replace(/(\d)~(\d)/g, "$1\\~$2");
  writeFileSync(`site/${d.html}`, page(d.title, marked.parse(md)));
}

const links = docs.map((d) => `<li><a href="${d.html}">${d.title}</a></li>`).join("");
writeFileSync(
  "site/index.html",
  page(
    "나의 영화 기록 문서",
    `<h1>나의 영화 기록 (My Cinema Journal) 문서</h1><p>김건희 / 20261336</p><ul>${links}</ul><p><a href="https://movie-log-rust.vercel.app/">웹앱 바로가기</a></p>`
  )
);

console.log("site 폴더에 HTML 파일 4개가 만들어졌습니다.");
