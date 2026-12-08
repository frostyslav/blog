import { defineAstroPaperConfig } from "./src/types/config";

export default defineAstroPaperConfig({
  site: {
    url: "https://blog.rostyslav.eu/",
    title: "Works on My Machine",
    description: "Projects I've worked on, the decisions behind them, and what went wrong.",
    author: "Rostyslav Fridman",
    profile: "https://cv.rostyslav.eu/",
    ogImage: "default-og.jpg",
    lang: "en",
    timezone: "Europe/Berlin",
    dir: "ltr",
  },
  posts: {
    perPage: 10,
    perIndex: 4,
    scheduledPostMargin: 15 * 60 * 1000,
  },
  features: {
    lightAndDarkMode: true,
    dynamicOgImage: true,
    showArchives: true,
    showBackButton: true,
    editPost: {
      enabled: false,
    },
    search: "pagefind",
  },
  socials: [
    { name: "github",   url: "https://github.com/frostyslav" },
    { name: "linkedin", url: "https://linkedin.com/in/rostyslavfridman/" },
    { name: "website",  url: "https://cv.rostyslav.eu/", linkTitle: "Rostyslav Fridman's personal website" },
  ],
  shareLinks: [
    { name: "whatsapp", url: "https://wa.me/?text=" },
    { name: "facebook", url: "https://www.facebook.com/sharer.php?u=" },
    { name: "x",        url: "https://x.com/intent/post?url=" },
    { name: "telegram", url: "https://t.me/share/url?url=" },
    { name: "pinterest", url: "https://pinterest.com/pin/create/button/?url=" },
    { name: "mail",     url: "mailto:?subject=See%20this%20post&body=" },
  ],
  // To enable comments, visit https://giscus.app, enter your repo details,
  // and copy the repo, repoId, category, and categoryId values below.
  giscus: {
    enabled: true,
    repo: "frostyslav/blog",
    repoId: "R_kgDOUE_EAQ",      // paste the value from giscus.app
    category: "Comments",    // e.g. "Announcements"
    categoryId: "DIC_kwDOUE_EAc4DF3ja",  // paste the value from giscus.app
  },
});