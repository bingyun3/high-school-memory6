/**
 * 第三十一轮：桌洞漫画的素材配置（换图片不需要改交互代码）。
 *
 * 每本书 = 一个版本：封面、封底、可选书脊、按顺序排列的内页、阅读方向、第一页在哪一侧、开本尺寸、版本信息。
 * 图片放在 src/assets/manga/<id>/ 下，文件名：
 *   cover.(jpg|png|webp)   正面封面
 *   back.(jpg|png|webp)    封底
 *   spine.(jpg|png|webp)   书脊（可选，竖长图）
 *   p001, p002, …          内页，按文件名排序就是页序（三位数字补零）
 * 同一本书的所有图片必须来自同一个版本（同一卷、同一语言、同一出版社），否则不要放进同一个文件夹。
 * 图片随游戏一起打包（离线单文件版也包含），但只在需要时解码：封面、封底、当前跨页和前后各一个跨页。
 *
 * 版权：这里不附带任何《哆啦A梦》的图片。请只放你有权在项目里使用的正版图片（例如自己购买并获准使用的扫描），
 * 不要放盗版站抓取的图片，也不要把官方试读当成可以随游戏分发的素材。
 */
import { TEST_BOOK, renderTestPage } from './mangaPages';

export interface MangaBookConfig {
  id: string;
  /** shown in the reading UI */
  label: string;
  edition: {
    title: string;
    volume: string;
    language: string;
    publisher: string | null; // null = 未确认，不要自行填写
    isbn: string | null; // null = 未确认，不要编造
    note: string;
  };
  /** 'rtl' 右开本（从右往左翻，日文原版和沿用原版版式的中文版常见），'ltr' 左开本 */
  direction: 'rtl' | 'ltr';
  /** the side of the first page (rtl books: left; ltr books: right); the other side of the first spread is the inside cover */
  firstPageSide: 'left' | 'right';
  /** one page, metres [估算 from the format] */
  size: { w: number; h: number };
  /** where its images come from: a folder under src/assets/manga, or the built-in original test book */
  source: { kind: 'files'; folder: string } | { kind: 'test' };
  /**
   * 第三十三轮：没有真实封面 / 封底时，用明确标注“临时书封”的纯文字封面（不把内页冒充原版封面）。
   * false = 必须有 cover / back 才算齐全。
   */
  temporaryCover?: boolean;
  /** 第三十五轮：没有封底图时用纯色封底 + 书名（不是“临时”标注，也不复制最后一页） */
  plainBack?: boolean;
  /** page texture height (px); defaults to MANGA_LIBRARY.pageTexHeight. Use the images' own height to avoid upscaling. */
  texHeight?: number;
}

export const MANGA_LIBRARY = {
  /**
   * 想放进课桌的书。它的图片不齐（没有封面或少于 2 张内页）时，游戏改用原创测试书，并在阅读界面上注明。
   * 也可以用网址参数 ?manga=<id> 临时指定（例如 ?manga=doraemon-v1 预览占位页）。
   */
  wanted: 'classmates-math-v1',
  /** texture height of one page (px): ≈ 1.5× a 1080p screen's page height in reading mode */
  pageTexHeight: 1600,
  coverTexHeight: 1024,
  books: [
    {
      id: 'doraemon-v1',
      label: '哆啦A梦 第 1 卷',
      edition: {
        title: '哆啦A梦',
        volume: '第 1 卷',
        language: '待定（与图片一致）',
        publisher: null,
        isbn: null,
        note: '待替换：请放入同一版本的封面、封底、内页图片，并核对阅读方向和第一页所在侧。',
      },
      direction: 'rtl', // [待核对] 按你选用的版本改：沿用日文原版版式的中文版为右开本
      firstPageSide: 'left',
      size: { w: 0.112, h: 0.174 }, // [估算] 新书判单行本 112 × 174 mm
      source: { kind: 'files', folder: 'doraemon-v1' },
    },
    {
      // 第三十五轮：用户提供的原创数学漫画（封面 + 正文 10 页），见 src/assets/manga/classmates-math-v1/README.txt
      id: 'classmates-math-v1',
      label: '同桌的函数搬家记',
      edition: {
        title: '同桌的函数搬家记',
        volume: '原创数学漫画 · 正文 10 页',
        language: '简体中文',
        publisher: null,
        isbn: null,
        note: '用户提供的原创漫画（manifest: classmates-math-v1）；封面不计入正文页数。',
      },
      direction: 'ltr', // manifest: left-to-right；每页从左到右、从上到下
      firstPageSide: 'right', // 第一页为右侧页（导入说明）
      size: { w: 0.12, h: 0.18 }, // 图片 1024 × 1536（2 : 3），开本按这个比例 [估算 尺寸]
      source: { kind: 'files', folder: 'classmates-math-v1' },
      plainBack: true,
      texHeight: 1536, // the pages' own height: no upscaling
    },
    {
      id: 'doraemon-short-31',
      label: '哆啦A梦短篇系列（三十一）',
      edition: {
        title: '哆啦A梦',
        volume: '短篇系列（三十一）',
        language: '待定（与图片一致）',
        publisher: null,
        isbn: null,
        note: '待导入：内页按故事顺序编号 p001…；没有真实封面时用临时书封。图片须是你有权在项目中使用的。',
      },
      direction: 'rtl', // [待核对] 导入后按图片实际的分镜顺序确认
      firstPageSide: 'left', // [待核对]
      size: { w: 0.112, h: 0.174 }, // [估算] 与单行本相同的开本；导入后按图片比例调整
      source: { kind: 'files', folder: 'doraemon-short-31' },
      temporaryCover: true,
    },
    {
      id: 'paper-plane',
      label: '纸飞机（原创测试书）',
      edition: { title: '纸飞机', volume: '短篇', language: '简体中文', publisher: null, isbn: null, note: '本项目原创的测试内容，用来验证阅读系统；不是《哆啦A梦》。' },
      direction: 'ltr',
      firstPageSide: 'right',
      size: { w: 0.128, h: 0.182 },
      source: { kind: 'test' },
    },
  ] as MangaBookConfig[],
};

// ------------------------------------------------------------------------------- image sources
/** every image under src/assets/manga, lazily (each one becomes its own small module; nothing is decoded until asked) */
const FILES: Record<string, () => Promise<string>> =
  // the offline single-file build (`--mode single`) can only carry what is inside its one script: there the images
  // come in as data URLs within the bundle (still decoded into textures only on demand); a normal build keeps each
  // image as a separate file fetched when first needed
  import.meta.env.MODE === 'single'
    ? Object.fromEntries(
        Object.entries(import.meta.glob('../assets/manga/**/*.{jpg,jpeg,png,webp}', { query: '?url', import: 'default', eager: true }) as Record<string, string>).map(([k, v]) => [k, () => Promise.resolve(v)]),
      )
    : (import.meta.glob('../assets/manga/**/*.{jpg,jpeg,png,webp}', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>);

function filesIn(folder: string) {
  const pre = `../assets/manga/${folder}/`;
  const all = Object.keys(FILES).filter((k) => k.startsWith(pre));
  const base = (k: string) => k.slice(pre.length).replace(/\.(jpe?g|png|webp)$/i, '');
  const find = (name: string) => all.find((k) => base(k).toLowerCase() === name);
  const pages = all.filter((k) => /^p\d+$/i.test(base(k))).sort((a, b) => parseInt(base(a).slice(1), 10) - parseInt(base(b).slice(1), 10));
  return { cover: find('cover'), back: find('back'), spine: find('spine'), pages };
}

export interface PageSource {
  book: MangaBookConfig;
  count: number;
  /** true: showing labelled placeholders (no real pages available) */
  placeholder: boolean;
  /** what is missing for the wanted book (empty when complete) */
  missing: string[];
  /** page images: 'cover' | 'back' | 'spine' | page index (0-based); resolve to a canvas fitted to the page size */
  load(which: 'cover' | 'back' | 'spine' | number): Promise<HTMLCanvasElement>;
}

/** Fit an image into the page's aspect (letterboxed on paper colour: nothing is cropped), at `height` px. */
function fit(img: CanvasImageSource & { width: number; height: number }, aspect: number, height: number) {
  const c = document.createElement('canvas');
  c.height = height;
  c.width = Math.round(height * aspect);
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7f4ec';
  g.fillRect(0, 0, c.width, c.height);
  const s = Math.min(c.width / img.width, c.height / img.height);
  const w = img.width * s;
  const h = img.height * s;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  return c;
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = url;
  });
}

/** A clearly marked placeholder page: no artwork, only what belongs here. */
function placeholderPage(book: MangaBookConfig, label: string, file: string, aspect: number, height: number) {
  const c = document.createElement('canvas');
  c.height = height;
  c.width = Math.round(height * aspect);
  const g = c.getContext('2d')!;
  const k = c.width / 400;
  g.fillStyle = '#efece4';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#b9b2a3';
  g.lineWidth = 6 * k;
  g.setLineDash([18 * k, 12 * k]);
  g.strokeRect(20 * k, 20 * k, c.width - 40 * k, c.height - 40 * k);
  g.setLineDash([]);
  g.fillStyle = '#6b6457';
  g.textAlign = 'center';
  g.font = `700 ${30 * k}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillText('待替换素材', c.width / 2, c.height * 0.38);
  g.font = `600 ${22 * k}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillText(`${book.edition.title} ${book.edition.volume}`, c.width / 2, c.height * 0.46);
  g.font = `800 ${46 * k}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillText(label, c.width / 2, c.height * 0.58);
  g.font = `${15 * k}px ui-monospace,Menlo,monospace`;
  g.fillText(`src/assets/manga/${(book.source as { folder: string }).folder}/${file}`, c.width / 2, c.height * 0.7);
  return c;
}

/** A plain, clearly labelled temporary cover (no artwork; not the original cover). */
/** A plain back: one colour and the title (for books without a back-cover image). */
function plainBack(book: MangaBookConfig, aspect: number, height: number) {
  const c = document.createElement('canvas');
  c.height = height;
  c.width = Math.round(height * aspect);
  const g = c.getContext('2d')!;
  const k = c.width / 400;
  g.fillStyle = '#e9dcc0';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#7a5a2e';
  g.textAlign = 'center';
  g.font = `700 ${26 * k}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillText(book.edition.title, c.width / 2, c.height * 0.5);
  return c;
}

function temporaryCover(book: MangaBookConfig, back: boolean, aspect: number, height: number) {
  const c = document.createElement('canvas');
  c.height = height;
  c.width = Math.round(height * aspect);
  const g = c.getContext('2d')!;
  const k = c.width / 400;
  g.fillStyle = '#d9d2c3';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#8a8170';
  g.fillRect(0, c.height * 0.08, c.width, c.height * 0.05);
  g.fillStyle = '#4a4438';
  g.textAlign = 'center';
  const F = '"PingFang SC","Microsoft YaHei",sans-serif';
  if (!back) {
    g.font = `800 ${40 * k}px ${F}`;
    g.fillText(book.edition.title, c.width / 2, c.height * 0.36);
    g.font = `600 ${24 * k}px ${F}`;
    g.fillText(book.edition.volume, c.width / 2, c.height * 0.44);
  }
  g.font = `700 ${22 * k}px ${F}`;
  g.fillText(back ? '临时封底' : '临时书封', c.width / 2, c.height * 0.7);
  g.font = `${16 * k}px ${F}`;
  g.fillText('非原版封面', c.width / 2, c.height * 0.76);
  return c;
}

/** The book the desk holds this session (wanted one if its images are there, else the test book). */
export function openLibrary(): PageSource {
  const q = new URLSearchParams(location.search).get('manga');
  const want = MANGA_LIBRARY.books.find((b) => b.id === (q ?? MANGA_LIBRARY.wanted)) ?? MANGA_LIBRARY.books[0];
  const H = MANGA_LIBRARY.pageTexHeight;
  const CH = MANGA_LIBRARY.coverTexHeight;
  const sourceFor = (book: MangaBookConfig, missing: string[], forcePlaceholder: boolean): PageSource => {
    const aspect = book.size.w / book.size.h;
    if (book.source.kind === 'test') {
      return {
        book,
        count: TEST_BOOK.pages.length,
        placeholder: false,
        missing,
        load: async (w) => (w === 'cover' ? renderTestPage(TEST_BOOK.cover, CH) : w === 'back' ? renderTestPage(TEST_BOOK.back, CH) : w === 'spine' ? renderTestPage(TEST_BOOK.cover, 64) : renderTestPage(TEST_BOOK.pages[w], H)),
      };
    }
    const f = filesIn(book.source.folder);
    if (forcePlaceholder) {
      const n = 12;
      return {
        book,
        count: n,
        placeholder: true,
        missing,
        load: async (w) =>
          w === 'cover' ? placeholderPage(book, '封面', 'cover.jpg', aspect, CH) : w === 'back' ? placeholderPage(book, '封底', 'back.jpg', aspect, CH) : w === 'spine' ? placeholderPage(book, '书脊', 'spine.jpg', 0.12, 256) : placeholderPage(book, `第 ${w + 1} 页`, `p${String(w + 1).padStart(3, '0')}.jpg`, aspect, H),
      };
    }
    const url = (k: string) => FILES[k]();
    return {
      book,
      count: f.pages.length,
      placeholder: false,
      missing,
      load: async (w) => {
        const key = w === 'cover' ? f.cover : w === 'back' ? f.back : w === 'spine' ? f.spine : f.pages[w];
        if (!key && w === 'back' && book.plainBack) return plainBack(book, aspect, CH);
        if (!key && (w === 'cover' || w === 'back') && book.temporaryCover) return temporaryCover(book, w === 'back', aspect, CH);
        if (!key) return placeholderPage(book, String(w), String(w), aspect, 256);
        const im = await loadImage(await url(key));
        return fit(im, w === 'spine' ? im.width / im.height : aspect, w === 'cover' || w === 'back' ? CH : w === 'spine' ? 256 : (book.texHeight ?? H));
      },
    };
  };
  if (want.source.kind === 'test') return sourceFor(want, [], false);
  const f = filesIn(want.source.folder);
  const missing: string[] = [];
  if (!f.cover && !want.temporaryCover) missing.push('cover（封面）');
  if (!f.back && !want.temporaryCover && !want.plainBack) missing.push('back（封底）');
  if (f.pages.length < 2) missing.push('p001… 内页（按页序编号）');
  if (!missing.length) return sourceFor(want, [], false);
  // incomplete: ?manga=<id> previews its labelled placeholders; otherwise the original test book stands in
  if (q === want.id) return sourceFor(want, missing, true);
  const test = MANGA_LIBRARY.books.find((b) => b.source.kind === 'test')!;
  return sourceFor(test, missing.map((m) => `${want.label}：${m}`), false);
}
