import * as cheerio from 'cheerio';

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'aren\'t', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can', 'can\'t', 'cannot',
  'could', 'couldn\'t', 'did', 'didn\'t', 'do', 'does', 'doesn\'t', 'doing', 'don\'t', 'down', 'during', 'each',
  'few', 'for', 'from', 'further', 'had', 'hadn\'t', 'has', 'hasn\'t', 'have', 'haven\'t', 'having', 'he', 'he\'d',
  'he\'ll', 'he\'s', 'her', 'here', 'here\'s', 'hers', 'herself', 'him', 'himself', 'his', 'how', 'how\'s', 'i',
  'i\'d', 'i\'ll', 'i\'m', 'i\'ve', 'if', 'in', 'into', 'is', 'isn\'t', 'it', 'it\'s', 'its', 'itself', 'let\'s',
  'me', 'more', 'most', 'mustn\'t', 'my', 'myself', 'no', 'nor', 'not', 'of', 'off', 'on', 'once', 'only', 'or',
  'other', 'ought', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'same', 'shan\'t', 'she', 'she\'d', 'she\'ll',
  'she\'s', 'should', 'shouldn\'t', 'so', 'some', 'such', 'than', 'that', 'that\'s', 'the', 'their', 'theirs',
  'them', 'themselves', 'then', 'there', 'there\'s', 'these', 'they', 'they\'d', 'they\'ll', 'they\'re', 'they\'ve',
  'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'wasn\'t', 'we', 'we\'d', 'we\'ll',
  'we\'re', 'we\'ve', 'were', 'weren\'t', 'what', 'what\'s', 'when', 'when\'s', 'where', 'where\'s', 'which',
  'while', 'who', 'who\'s', 'whom', 'why', 'why\'s', 'with', 'won\'t', 'would', 'wouldn\'t', 'you', 'you\'d',
  'you\'ll', 'you\'re', 'you\'ve', 'your', 'yours', 'yourself', 'yourselves', 'also', 'will', 'just', 'get', 'like'
]);

export function normalizeUrl(rawUrl) {
  let url = (rawUrl || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url;
  }
  return url;
}

export async function fetchAndAnalyzeUrl(targetUrl) {
  const url = normalizeUrl(targetUrl);
  const parsedUrl = new URL(url);
  const startTime = Date.now();

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000)
  });

  const responseTimeMs = Date.now() - startTime;
  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    // Non-HTML content (e.g. JSON, PDF, Image)
    const text = await response.text();
    return {
      url,
      finalUrl: response.url || url,
      domain: parsedUrl.hostname,
      statusCode: response.status,
      responseTimeMs,
      contentType,
      isHtml: false,
      title: parsedUrl.pathname.split('/').pop() || parsedUrl.hostname,
      description: `Non-HTML content (${contentType})`,
      contentSizeKb: (text.length / 1024).toFixed(1),
      wordCount: text.split(/\s+/).filter(Boolean).length
    };
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  // 1. Identity & Metadata
  const title = (
    $('meta[property="og:title"]').attr('content') ||
    $('meta[name="twitter:title"]').attr('content') ||
    $('title').text() ||
    ''
  ).trim();

  const description = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    ''
  ).trim();

  const siteName = (
    $('meta[property="og:site_name"]').attr('content') ||
    parsedUrl.hostname.replace(/^www\./, '')
  );

  let ogImage = (
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    $('meta[name="twitter:image:src"]').attr('content') ||
    ''
  );
  if (ogImage && !ogImage.startsWith('http')) {
    try {
      ogImage = new URL(ogImage, url).href;
    } catch (_) {}
  }

  let favicon = (
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href') ||
    $('link[rel="apple-touch-icon"]').attr('href') ||
    ''
  );
  if (favicon && !favicon.startsWith('http')) {
    try {
      favicon = new URL(favicon, url).href;
    } catch (_) {}
  }
  if (!favicon) {
    favicon = `https://www.google.com/s2/favicons?domain=${parsedUrl.hostname}&sz=64`;
  }

  const canonical = $('link[rel="canonical"]').attr('href') || '';
  const author = (
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    $('[rel="author"]').first().text() ||
    ''
  ).trim();
  const lang = $('html').attr('lang') || 'en';

  // 2. Structured Data (JSON-LD)
  let schemaData = [];
  let detectedType = null;
  let detectedPrice = null;
  let detectedCurrency = null;
  let detectedRating = null;
  let detectedReviewCount = null;
  let detectedBrand = null;

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).html() || '{}');
      const items = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
      items.forEach(item => {
        if (!item || typeof item !== 'object') return;
        schemaData.push(item);

        if (!detectedType && item['@type']) {
          detectedType = Array.isArray(item['@type']) ? item['@type'].join(', ') : item['@type'];
        }

        // Product specs / price
        if (item.offers) {
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          if (offer && offer.price) {
            detectedPrice = offer.price;
            detectedCurrency = offer.priceCurrency || '$';
          }
        } else if (item.price) {
          detectedPrice = item.price;
          detectedCurrency = item.priceCurrency || '$';
        }

        // Rating
        if (item.aggregateRating) {
          detectedRating = item.aggregateRating.ratingValue;
          detectedReviewCount = item.aggregateRating.reviewCount || item.aggregateRating.ratingCount;
        }

        // Brand
        if (item.brand) {
          detectedBrand = typeof item.brand === 'object' ? item.brand.name : item.brand;
        }
      });
    } catch (_) {}
  });

  // Fallback e-commerce / meta price extraction
  if (!detectedPrice) {
    const metaPrice = $('meta[property="product:price:amount"]').attr('content') ||
                      $('meta[property="og:price:amount"]').attr('content');
    if (metaPrice) {
      detectedPrice = metaPrice;
      detectedCurrency = $('meta[property="product:price:currency"]').attr('content') ||
                         $('meta[property="og:price:currency"]').attr('content') || '$';
    }
  }

  // 3. Headings Structure
  const headings = {
    h1: [],
    h2: [],
    h3: []
  };

  $('h1').each((_, el) => {
    const txt = $(el).text().trim().replace(/\s+/g, ' ');
    if (txt && headings.h1.length < 8) headings.h1.push(txt);
  });
  $('h2').each((_, el) => {
    const txt = $(el).text().trim().replace(/\s+/g, ' ');
    if (txt && headings.h2.length < 12) headings.h2.push(txt);
  });
  $('h3').each((_, el) => {
    const txt = $(el).text().trim().replace(/\s+/g, ' ');
    if (txt && headings.h3.length < 12) headings.h3.push(txt);
  });

  // 4. Feature points / Bullet list items
  const features = [];
  $('ul li, ol li').each((_, el) => {
    const txt = $(el).text().trim().replace(/\s+/g, ' ');
    // Filter out menu items, short navigation crumbs, or giant walls of text
    if (txt.length >= 15 && txt.length <= 160 && features.length < 10) {
      features.push(txt);
    }
  });

  // 5. Clean Body Text Extraction
  const clone = $.load(html);
  clone('script, style, noscript, svg, nav, footer, header, [role="navigation"], [role="banner"], [role="contentinfo"], iframe, aside').remove();
  const rawBodyText = clone('body').text().replace(/\s+/g, ' ').trim();
  const words = rawBodyText.match(/\b[\p{L}\p{N}'-]+\b/gu) || [];
  const wordCount = words.length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 200));

  // Extract a 350-character clean sample snippet
  const snippet = rawBodyText.slice(0, 350) + (rawBodyText.length > 350 ? '...' : '');

  // 6. Keywords & Topic Analysis
  const frequencyMap = {};
  for (const w of words) {
    const word = w.toLowerCase();
    if (word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word)) {
      frequencyMap[word] = (frequencyMap[word] || 0) + 1;
    }
  }

  const topKeywords = Object.entries(frequencyMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 16)
    .map(([term, count]) => ({ term, count }));

  // 7. Technical & SEO Metrics
  const images = $('img');
  let imagesWithAlt = 0;
  images.each((_, el) => {
    if ($(el).attr('alt') && $(el).attr('alt').trim()) imagesWithAlt++;
  });

  const links = $('a[href]');
  let internalLinks = 0;
  let externalLinks = 0;
  links.each((_, el) => {
    const href = $(el).attr('href') || '';
    if (href.startsWith('#') || href.startsWith('javascript:')) return;
    if (href.startsWith('http')) {
      try {
        const linkUrl = new URL(href);
        if (linkUrl.hostname === parsedUrl.hostname) internalLinks++;
        else externalLinks++;
      } catch (_) {
        externalLinks++;
      }
    } else {
      internalLinks++;
    }
  });

  const hasViewport = $('meta[name="viewport"]').length > 0;
  const hasHttps = parsedUrl.protocol === 'https:';
  const hasCsp = !!response.headers.get('content-security-policy');
  const hasHsts = !!response.headers.get('strict-transport-security');

  // Compute a 0-100 SEO / Completeness Score
  let seoScore = 0;
  if (title && title.length >= 10 && title.length <= 70) seoScore += 25;
  else if (title) seoScore += 15;

  if (description && description.length >= 50 && description.length <= 165) seoScore += 25;
  else if (description) seoScore += 15;

  if (headings.h1.length === 1) seoScore += 15;
  else if (headings.h1.length > 1) seoScore += 8;

  if (ogImage) seoScore += 10;
  if (hasHttps) seoScore += 10;
  if (hasViewport) seoScore += 5;
  if (images.length === 0 || imagesWithAlt / (images.length || 1) > 0.5) seoScore += 5;
  if (schemaData.length > 0) seoScore += 5;

  return {
    url,
    finalUrl: response.url || url,
    domain: parsedUrl.hostname,
    statusCode: response.status,
    responseTimeMs,
    contentType,
    isHtml: true,
    identity: {
      title,
      description,
      siteName,
      favicon,
      ogImage,
      canonical,
      author,
      lang
    },
    schema: {
      type: detectedType || 'WebPage',
      price: detectedPrice ? `${detectedCurrency}${detectedPrice}` : null,
      rating: detectedRating ? Number(detectedRating).toFixed(1) : null,
      reviewCount: detectedReviewCount || null,
      brand: detectedBrand || null,
      totalSchemas: schemaData.length
    },
    headings,
    features,
    content: {
      wordCount,
      readingTimeMin,
      snippet,
      contentSizeKb: (html.length / 1024).toFixed(1)
    },
    keywords: topKeywords,
    keywordSet: Object.keys(frequencyMap).slice(0, 50),
    technical: {
      imagesTotal: images.length,
      imagesWithAlt,
      linksInternal: internalLinks,
      linksExternal: externalLinks,
      hasViewport,
      hasHttps,
      hasCsp,
      hasHsts,
      seoScore
    }
  };
}
