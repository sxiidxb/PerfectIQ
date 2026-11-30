declare namespace chrome {
  namespace runtime {
    const id: string | undefined;
    const lastError: { message?: string } | undefined;
    function getURL(path: string): string;
    function getManifest(): { version?: string; name?: string };
    function openOptionsPage(): void;
    function sendMessage(message: unknown, callback?: (response: unknown) => void): void;
    const onMessage: {
      addListener(
        listener: (
          message: any,
          sender: any,
          sendResponse: (response: unknown) => void
        ) => boolean | void
      ): void;
      removeListener(
        listener: (
          message: any,
          sender: any,
          sendResponse: (response: unknown) => void
        ) => boolean | void
      ): void;
    };
    const onInstalled: { addListener(listener: (details: { reason: string }) => void): void };
    const onStartup: { addListener(listener: () => void): void };
  }

  namespace storage {
    interface StorageChange {
      oldValue?: unknown;
      newValue?: unknown;
    }
    const local: {
      get(keys: string[] | Record<string, unknown>, callback: (items: Record<string, any>) => void): void;
      set(items: Record<string, unknown>, callback?: () => void): void;
      remove(keys: string | string[], callback?: () => void): void;
    };
    const onChanged: {
      addListener(
        listener: (changes: Record<string, StorageChange>, areaName: string) => void
      ): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      active?: boolean;
    }
    function query(queryInfo: Record<string, unknown>, callback: (tabs: Tab[]) => void): void;
    function create(properties: { url: string }): void;
    function sendMessage<T = unknown>(
      tabId: number,
      message: unknown,
      callback: (response: T) => void
    ): void;
    function sendMessage<T = unknown>(
      tabId: number,
      message: unknown
    ): Promise<T>;
  }

  namespace contextMenus {
    interface ContextMenuCreateProperties {
      id: string;
      title: string;
      type?: "normal" | "checkbox" | "radio" | "separator";
      parentId?: string;
      contexts?: Array<"all" | "video" | "link" | "page" | "selection" | "image" | "editable">;
      documentUrlPatterns?: string[];
      targetUrlPatterns?: string[];
      visible?: boolean;
      enabled?: boolean;
    }
    interface OnClickData {
      menuItemId: string | number;
      parentMenuItemId?: string | number;
      linkUrl?: string;
      srcUrl?: string;
      pageUrl?: string;
      frameUrl?: string;
    }
    function create(properties: ContextMenuCreateProperties, callback?: () => void): void;
    function removeAll(callback?: () => void): void;
    function update(
      id: string,
      properties: Partial<ContextMenuCreateProperties>,
      callback?: () => void
    ): void;
    const onClicked: {
      addListener(listener: (info: OnClickData, tab?: tabs.Tab) => void): void;
    };
  }

  namespace downloads {
    interface DownloadOptions {
      url: string;
      filename?: string;
      saveAs?: boolean;
      conflictAction?: "uniquify" | "overwrite" | "prompt";
      headers?: Array<{ name: string; value: string }>;
    }
    interface DownloadDelta {
      id: number;
      state?: { previous?: string; current?: string };
      error?: { previous?: string; current?: string };
    }
    function download(options: DownloadOptions, callback?: (downloadId: number) => void): void;
    const onChanged: {
      addListener(listener: (delta: DownloadDelta) => void): void;
      removeListener(listener: (delta: DownloadDelta) => void): void;
    };
  }

  namespace declarativeNetRequest {
    interface Rule {
      id: number;
      priority: number;
      action: { type: "block" | "allow" | "upgradeScheme" | "modifyHeaders" };
      condition: {
        initiatorDomains?: string[];
        excludedInitiatorDomains?: string[];
        requestDomains?: string[];
        excludedRequestDomains?: string[];
        urlFilter?: string;
        regexFilter?: string;
        resourceTypes?: string[];
      };
    }
    const MAX_NUMBER_OF_DYNAMIC_RULES: number;
    function getDynamicRules(callback: (rules: Rule[]) => void): void;
    function updateDynamicRules(
      options: { addRules?: Rule[]; removeRuleIds?: number[] },
      callback?: () => void
    ): void;
  }

  namespace action {
    function setBadgeText(details: { text: string; tabId?: number }): void;
    function setBadgeBackgroundColor(details: { color: string; tabId?: number }): void;
    function setTitle(details: { title: string; tabId?: number }): void;
  }

  namespace permissions {
    interface Permissions {
      origins?: string[];
      permissions?: string[];
    }
    function contains(permissions: Permissions, callback: (result: boolean) => void): void;
    function request(permissions: Permissions, callback: (result: boolean) => void): void;
  }

  namespace alarms {
    interface Alarm {
      name: string;
      scheduledTime?: number;
      periodInMinutes?: number;
    }
    function create(name: string, info: { delayInMinutes?: number; periodInMinutes?: number }): void;
    const onAlarm: { addListener(listener: (alarm: Alarm) => void): void };
  }

  namespace notifications {
    interface NotificationOptions {
      type: "basic" | "image" | "list" | "progress";
      iconUrl: string;
      title: string;
      message: string;
      contextMessage?: string;
      priority?: number;
    }
    function create(id: string, options: NotificationOptions, callback?: (id: string) => void): void;
    function clear(id: string, callback?: (wasCleared: boolean) => void): void;
    const onClicked: { addListener(listener: (id: string) => void): void };
  }
}
