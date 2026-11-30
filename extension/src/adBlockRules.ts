type AdResourceType = "script" | "image" | "xmlhttprequest" | "media" | "sub_frame";

type YouTubeAdRule = {
  id: number;
  priority: number;
  action: { type: "block" };
  condition: {
    initiatorDomains?: string[];
    requestDomains?: string[];
    urlFilter?: string;
    regexFilter?: string;
    resourceTypes: AdResourceType[];
  };
};

const AD_HOST_RESOURCE_TYPES: AdResourceType[] = [
  "script",
  "image",
  "xmlhttprequest",
  "media",
  "sub_frame",
];

function hostRule(id: number, requestDomain: string): YouTubeAdRule {
  return {
    id,
    priority: 1,
    action: { type: "block" },
    condition: {
      initiatorDomains: ["youtube.com"],
      requestDomains: [requestDomain],
      resourceTypes: [...AD_HOST_RESOURCE_TYPES],
    },
  };
}

export const YOUTUBE_AD_HOST_RULES: YouTubeAdRule[] = [
  hostRule(101, "doubleclick.net"),
  hostRule(102, "googlesyndication.com"),
  hostRule(103, "googleadservices.com"),
  hostRule(104, "googleads.g.doubleclick.net"),
  hostRule(105, "static.doubleclick.net"),
  hostRule(106, "adservice.google"),
  hostRule(107, "pagead2.googlesyndication.com"),
];

export const YOUTUBE_AD_PATH_RULES: YouTubeAdRule[] = [
  {
    id: 201,
    priority: 1,
    action: { type: "block" },
    condition: {
      urlFilter: "||youtube.com/pagead/",
      resourceTypes: [...AD_HOST_RESOURCE_TYPES],
    },
  },
  {
    id: 202,
    priority: 1,
    action: { type: "block" },
    condition: {
      urlFilter: "||youtube.com/api/stats/ads^",
      resourceTypes: ["xmlhttprequest", "image"],
    },
  },
  {
    id: 203,
    priority: 1,
    action: { type: "block" },
    condition: {
      urlFilter: "||youtube.com/youtubei/v1/player/ad_break^",
      resourceTypes: ["xmlhttprequest"],
    },
  },
  {
    id: 204,
    priority: 1,
    action: { type: "block" },
    condition: {
      regexFilter:
        "^https?://([^/]+\\.)?youtube\\.com/get_video_info\\?([^#]*&)?(ad[a-z0-9_]*|preroll|midroll|postroll)=",
      resourceTypes: ["xmlhttprequest"],
    },
  },
];
