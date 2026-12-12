// A single render supplies all three editions. Only the four public scores,
// the generated heading, issue date and public address reach this printer.
export const editions = {
  paper: "信纸",
  night: "星夜",
  view: "纯景",
};
const W = 1080,
  H = 1440;
const serif = '"Planet Serif", "Songti SC", "Noto Serif CJK SC", serif';
const body = '"PingFang SC", "Microsoft YaHei", sans-serif';
const rust = "#a1442c",
  navy = "#203553",
  paper = "#fcf7e9",
  gold = "#ffdda1";

// The die includes an orbital ring, a four-point star and three cancellation waves.
function postmark(ctx, x, y, date) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.17);
  ctx.strokeStyle = ctx.fillStyle = rust;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.globalAlpha = 0.86;
  for (const r of [104, 96]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const y of [-15, 0, 15]) {
    ctx.beginPath();
    ctx.moveTo(-213, y - 35);
    ctx.bezierCurveTo(-164, y - 61, -142, y + 12, -78, y - 23);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.font = "600 26px " + serif;
  for (const [i, letter] of Array.from("星球邮局").entries()) {
    ctx.save();
    ctx.rotate((i - 1.5) * 0.47);
    ctx.fillText(letter, 0, -59);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(0, -5);
  ctx.rotate(-0.27);
  ctx.beginPath();
  ctx.arc(0, 0, 33, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, 59, 11, 0, -0.99, Math.PI + 0.99);
  ctx.stroke();
  for (const [a, b, r] of [
    [47, -23, 10],
    [-44, -25, 5],
    [24, 36, 6],
  ]) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 ? r * 0.32 : r;
      ctx.lineTo(a + rad * Math.sin((i * Math.PI) / 4), b + rad * Math.cos((i * Math.PI) / 4));
    }
    ctx.fill();
  }
  ctx.restore();
  ctx.font = "600 22px " + serif;
  ctx.fillText(date, 0, 66, 125);
  ctx.restore();
}

function impression(ctx, path, x, y, color) {
  ctx.save();
  ctx.translate(x - 21, y - 21);
  ctx.scale(42 / 32, 42 / 32);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke(new Path2D(path));
  ctx.restore();
}

export function preparePrint(card, { title, marks, code, linkText }) {
  const original = document.createElement("canvas");
  original.width = W;
  original.height = H;
  original.getContext("2d").drawImage(card, 0, 0, W, H);
  const ctx = card.getContext("2d");
  const date = new Date();
  const issue = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((v) => String(v).padStart(2, "0"))
    .join(".");
  const text = (label, x, y, size, color, align = "left", tracking = 0, type = serif, max = 958) => {
    ctx.save();
    ctx.textAlign = align;
    ctx.font = (type === serif ? "600 " : "500 ") + size + "px " + type;
    ctx.fillStyle = color;
    if ("letterSpacing" in ctx) ctx.letterSpacing = tracking + "px";
    ctx.fillText(label, x, y, max);
    ctx.restore();
  };
  function rule(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function results(y, night) {
    const ink = night ? paper : navy,
      tint = night ? gold : rust;
    marks.forEach(({ label, score, icon }, i) => {
      const x = 180 + 240 * i;
      if (i) rule(x - 120, y - 43, 1.5, 78, night ? "#ffdfa566" : "#d7cfbd");
      impression(ctx, icon, x - 50, y - 28, tint);
      text(label, x - 50, y + 30, 30, ink, "center", 3, body);
      text(String(score), x + 37, y + 22, 67, ink, "center", 0, serif, 92);
    });
  }
  function stationery() {
    rule(0, 0, W, H, paper);
    text("星球邮局", 60, 81, 30, rust, "left", 6, body);
    rule(228, 69, 52, 2, rust);
    text(code, 302, 81, 30, navy, "left", 3);
    text(title[0], 58, 192, 73, navy, "left", 5, serif, 650);
    text(title[1], 58, 284, 73, navy, "left", 5, serif, 650);
    postmark(ctx, 902, 176, issue);
    // Preserve the horizon and the entire circumference of the globe.
    ctx.drawImage(original, 0, 230, W, 923, 54, 340, 972, 831);
    results(1258, false);
    rule(56, 1339, 968, 2, "#d7cfbd");
    text("寄给明天的你", 58, 1402, 30, rust, "left", 5);
    text(linkText || "你的小星球", 1023, 1402, 28, navy, "right", linkText ? 0 : 5, body, 664);
  }
  function nightSky() {
    ctx.drawImage(original, 0, 0);
    const wash = ctx.createLinearGradient(0, 0, 0, H);
    wash.addColorStop(0, "#09152c88");
    wash.addColorStop(0.24, "#141e3900");
    wash.addColorStop(0.72, "#131e3700");
    wash.addColorStop(0.84, "#0c1d3db0");
    wash.addColorStop(1, "#0a1831f0");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    text("星 球 邮 局", 540, 78, 30, gold, "center", 5, body);
    for (const side of [-1, 1]) {
      const x = 540 + side * 154;
      rule(x + (side < 0 ? -92 : 8), 67, 84, 1.5, "#ffdfa58c");
      ctx.save();
      ctx.translate(x, 68);
      ctx.rotate(Math.PI / 4);
      rule(-4, -4, 8, 8, gold);
      ctx.restore();
    }
    text(title[0], 540, 186, 73, paper, "center", 6);
    text(title[1], 540, 282, 73, paper, "center", 6);
    results(1224, true);
    rule(68, 1311, 944, 1.5, "#ffdfa570");
    text(code, 68, 1381, 30, gold, "left", 3);
    text(
      linkText || "寄给明天的你",
      540,
      1381,
      29,
      paper,
      "center",
      linkText ? 0 : 6,
      linkText ? body : serif,
      514,
    );
    text(issue, 1012, 1381, 30, gold, "right", 2);
  }
  return function print(style = "paper") {
    if (style === "view") return original.toDataURL("image/png");
    if (style === "night") nightSky();
    else stationery();
    return card.toDataURL("image/png");
  };
}
