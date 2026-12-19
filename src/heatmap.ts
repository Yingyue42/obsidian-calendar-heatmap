import { App, MarkdownRenderChild, Platform, TFile, moment, normalizePath } from "obsidian";
import type CalendarPlusPlugin from "./main";

const MONTH_LABELS = [
	"1月", "2月", "3月", "4月", "5月", "6月",
	"7月", "8月", "9月", "10月", "11月", "12月",
];

function toDateKey(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

function formatChineseDate(date: Date): string {
	return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function parseFrontmatterDate(value: unknown): string | null {
	if (value == null) {
		return null;
	}
	if (value instanceof Date && !Number.isNaN(value.getTime())) {
		return toDateKey(value);
	}
	if (typeof value === "number" && Number.isFinite(value)) {
		const ms = value < 1e11 ? value * 1000 : value;
		const d = new Date(ms);
		return Number.isNaN(d.getTime()) ? null : toDateKey(d);
	}
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (!trimmed) {
			return null;
		}
		const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(trimmed);
		if (match) {
			const year = Number(match[1]);
			const month = Number(match[2]);
			const day = Number(match[3]);
			if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
				return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
			}
		}
		const parsed = moment(trimmed);
		if (parsed.isValid()) {
			return parsed.format("YYYY-MM-DD");
		}
	}
	return null;
}

function parseExcludedFolders(raw: string): string[] {
	return raw
		.split(/[\n,]/)
		.map((s) => s.trim().replace(/^\/+|\/+$/g, ""))
		.filter((s) => s.length > 0)
		.map((s) => normalizePath(s));
}

function isExcludedPath(filePath: string, excludedFolders: string[]): boolean {
	for (const folder of excludedFolders) {
		if (filePath === folder || filePath.startsWith(`${folder}/`)) {
			return true;
		}
	}
	return false;
}

function getLevel(count: number): 0 | 1 | 2 | 3 | 4 {
	if (count <= 0) return 0;
	if (count === 1) return 1;
	if (count === 2) return 2;
	if (count <= 4) return 3;
	return 4;
}

function collectFilesByDate(
	app: App,
	startKey: string,
	endKey: string,
	propName: string,
	excludedFolders: string[]
): { filesByDay: Map<string, TFile[]>; totalCount: number } {
	const filesByDay = new Map<string, TFile[]>();
	let totalCount = 0;

	const files = app.vault.getMarkdownFiles();
	for (const file of files) {
		if (excludedFolders.length > 0 && isExcludedPath(file.path, excludedFolders)) {
			continue;
		}

		let dateKey: string | null = null;
		if (propName) {
			const fm = app.metadataCache.getFileCache(file)?.frontmatter;
			if (fm && propName in fm) {
				dateKey = parseFrontmatterDate(fm[propName]);
			}
		}
		if (!dateKey) {
			dateKey = toDateKey(new Date(file.stat.ctime));
		}

		if (dateKey < startKey || dateKey > endKey) {
			continue;
		}

		let list = filesByDay.get(dateKey);
		if (!list) {
			list = [];
			filesByDay.set(dateKey, list);
		}
		list.push(file);
		totalCount++;
	}

	return { filesByDay, totalCount };
}

export class HeatmapRenderChild extends MarkdownRenderChild {
	private source: string;
	private plugin: CalendarPlusPlugin;
	private refreshTimer: number | null = null;
	private activePopover: HTMLElement | null = null;
	private cleanupPopoverListeners: (() => void) | null = null;
	private unregisterSettingsHook: (() => void) | null = null;
	private scrollCleanup: (() => void) | null = null;

	constructor(containerEl: HTMLElement, source: string, plugin: CalendarPlusPlugin) {
		super(containerEl);
		this.source = source;
		this.plugin = plugin;
	}

	onload(): void {
		this.render();
		this.unregisterSettingsHook = this.plugin.registerHeatmapRenderer(() => this.render());

		const app = this.plugin.app;
		this.registerEvent(app.vault.on("create", () => this.scheduleRefresh()));
		this.registerEvent(app.vault.on("delete", () => this.scheduleRefresh()));
		this.registerEvent(app.vault.on("rename", () => this.scheduleRefresh()));
		this.registerEvent(app.metadataCache.on("changed", () => this.scheduleRefresh()));
	}

	onunload(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
			this.refreshTimer = null;
		}
		this.closePopover();
		if (this.scrollCleanup) {
			this.scrollCleanup();
			this.scrollCleanup = null;
		}
		if (this.unregisterSettingsHook) {
			this.unregisterSettingsHook();
			this.unregisterSettingsHook = null;
		}
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
		}
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.render();
		}, 250);
	}

	private closePopover(): void {
		if (this.cleanupPopoverListeners) {
			this.cleanupPopoverListeners();
			this.cleanupPopoverListeners = null;
		}
		if (this.activePopover) {
			this.activePopover.remove();
			this.activePopover = null;
		}
	}

	private openPopover(anchor: HTMLElement, date: Date, files: TFile[]): void {
		this.closePopover();

		const popover = document.body.createDiv({ cls: "calp-hm-popover" });
		const header = popover.createDiv({ cls: "calp-hm-popover-header" });
		header.setText(`${formatChineseDate(date)} · 新建 ${files.length} 篇`);

		const list = popover.createDiv({ cls: "calp-hm-popover-list" });
		const sorted = [...files].sort((a, b) => a.basename.localeCompare(b.basename, "zh-CN"));

		for (const file of sorted) {
			const item = list.createEl("button", {
				cls: "calp-hm-popover-item",
				attr: { type: "button" },
			});
			item.createSpan({ cls: "calp-hm-popover-name", text: file.basename });
			if (file.parent && file.parent.path && file.parent.path !== "/") {
				item.createSpan({ cls: "calp-hm-popover-folder", text: file.parent.path });
			}
			item.addEventListener("click", (event: MouseEvent) => {
				event.stopPropagation();
				const leaf = this.plugin.app.workspace.getLeaf(
					event.ctrlKey || event.metaKey ? "tab" : false
				);
				void leaf.openFile(file);
				this.closePopover();
			});
		}

		// Position near the clicked cell within viewport bounds
		const rect = anchor.getBoundingClientRect();
		const popRect = popover.getBoundingClientRect();
		const margin = 8;
		let left = rect.left + rect.width / 2 - popRect.width / 2;
		left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));
		let top = rect.bottom + 6;
		if (top + popRect.height > window.innerHeight - margin) {
			top = Math.max(margin, rect.top - popRect.height - 6);
		}
		popover.style.left = `${left}px`;
		popover.style.top = `${top}px`;

		this.activePopover = popover;

		const onOutsideClick = (event: MouseEvent) => {
			const target = event.target as Node | null;
			if (target && !popover.contains(target) && !anchor.contains(target)) {
				this.closePopover();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				this.closePopover();
			}
		};
		const onScroll = (event: Event) => {
			const target = event.target as Node | null;
			if (target && popover.contains(target)) {
				return;
			}
			this.closePopover();
		};

		window.setTimeout(() => {
			document.addEventListener("mousedown", onOutsideClick);
			document.addEventListener("keydown", onKeyDown);
			window.addEventListener("scroll", onScroll, true);
		}, 0);

		this.cleanupPopoverListeners = () => {
			document.removeEventListener("mousedown", onOutsideClick);
			document.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("scroll", onScroll, true);
		};
	}

	private render(): void {
		this.closePopover();
		if (this.scrollCleanup) {
			this.scrollCleanup();
			this.scrollCleanup = null;
		}
		const root = this.containerEl;
		root.empty();

		const trimmed = this.source.trim();
		let fixedYear: number | null = null;
		if (trimmed.length > 0) {
			if (/^\d{4}$/.test(trimmed)) {
				fixedYear = Number(trimmed);
			} else {
				root.createDiv({
					cls: "calp-hm-error",
					text: "heatmap 语法提示：留空显示最近一年，或仅填写四位年份（如 2026）。",
				});
				return;
			}
		}

		const now = new Date();
		const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const phoneMonths = this.plugin.settings.phoneMonths ?? 6;
		const isPhoneLimited = !fixedYear && Platform.isPhone && phoneMonths < 12;
		let rangeStart: Date;
		if (fixedYear) {
			rangeStart = new Date(fixedYear, 0, 1);
		} else {
			const startMoment = isPhoneLimited
				? moment(today).subtract(phoneMonths, "months").add(1, "day")
				: moment(today).subtract(1, "year").add(1, "day");
			const rawStart = startMoment.toDate();
			rangeStart = new Date(rawStart.getFullYear(), rawStart.getMonth(), rawStart.getDate());
		}
		const rangeEnd = fixedYear ? new Date(fixedYear, 11, 31) : today;

		const startKey = toDateKey(rangeStart);
		const endKey = toDateKey(rangeEnd);

		const { weekStart, createdDateProperty, excludedFolders } = this.plugin.settings;
		const excluded = parseExcludedFolders(excludedFolders);
		const { filesByDay, totalCount } = collectFilesByDate(
			this.plugin.app,
			startKey,
			endKey,
			createdDateProperty.trim(),
			excluded
		);

		// Align to week boundaries (DST-safe day iteration)
		const startOffset = (rangeStart.getDay() - weekStart + 7) % 7;
		const gridStart = new Date(
			rangeStart.getFullYear(),
			rangeStart.getMonth(),
			rangeStart.getDate() - startOffset
		);

		const weeks: Date[][] = [];
		const cursor = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate());
		while (cursor <= rangeEnd) {
			const week: Date[] = [];
			for (let d = 0; d < 7; d++) {
				week.push(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()));
				cursor.setDate(cursor.getDate() + 1);
			}
			weeks.push(week);
		}

		const weekCount = weeks.length;

		// Compute month label column indices
		const monthMarkers: Array<{ col: number; label: string }> = [];
		let lastMonth = -1;
		for (let w = 0; w < weekCount; w++) {
			const week = weeks[w];
			// Find first in-range day of the week that starts a new month
			for (const day of week) {
				if (day < rangeStart || day > rangeEnd) {
					continue;
				}
				const m = day.getMonth();
				if (w === 0 && lastMonth === -1) {
					monthMarkers.push({ col: w, label: MONTH_LABELS[m] });
					lastMonth = m;
					break;
				}
				if (day.getDate() === 1 && m !== lastMonth) {
					// Avoid overlapping the initial partial month if col 1 immediately starts a new month
					if (monthMarkers.length === 1 && monthMarkers[0].col === 0 && w <= 1) {
						monthMarkers[0] = { col: w, label: MONTH_LABELS[m] };
					} else {
						monthMarkers.push({ col: w, label: MONTH_LABELS[m] });
					}
					lastMonth = m;
					break;
				}
			}
		}

		const wrapper = root.createDiv({ cls: "calp-hm-wrap" });
		const scroll = wrapper.createDiv({ cls: "calp-hm-scroll" });
		scroll.addEventListener(
			"wheel",
			(event: WheelEvent) => {
				if (scroll.scrollWidth <= scroll.clientWidth) {
					return;
				}
				if (event.ctrlKey || event.metaKey || event.deltaY === 0) {
					return;
				}
				if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
					return;
				}
				const delta =
					event.deltaMode === 1
						? event.deltaY * 16
						: event.deltaMode === 2
							? event.deltaY * scroll.clientWidth
							: event.deltaY;
				const atLeft = scroll.scrollLeft <= 0;
				const atRight = scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 1;
				if ((delta < 0 && atLeft) || (delta > 0 && atRight)) {
					return;
				}
				event.preventDefault();
				scroll.scrollLeft = Math.max(
					0,
					Math.min(scroll.scrollWidth - scroll.clientWidth, scroll.scrollLeft + delta)
				);
			},
			{ passive: false }
		);
		const board = scroll.createDiv({ cls: "calp-hm-board" });

		// Top month label row
		const monthsRow = board.createDiv({ cls: "calp-hm-months" });
		monthsRow.style.setProperty("--calp-weeks", String(weekCount));
		for (const marker of monthMarkers) {
			const el = monthsRow.createSpan({ cls: "calp-hm-month", text: marker.label });
			el.style.gridColumnStart = String(marker.col + 1);
		}

		// Main body: left weekday labels + 7xN grid
		const body = board.createDiv({ cls: "calp-hm-body" });
		const weekdayCol = body.createDiv({ cls: "calp-hm-weekdays" });
		const labelMap =
			weekStart === 1
				? { 0: "周一", 2: "周三", 4: "周五" }
				: { 1: "周一", 3: "周三", 5: "周五" };
		for (let r = 0; r < 7; r++) {
			weekdayCol.createSpan({
				cls: "calp-hm-weekday",
				text: labelMap[r as keyof typeof labelMap] ?? "",
			});
		}

		const grid = body.createDiv({ cls: "calp-hm-grid" });
		grid.style.setProperty("--calp-weeks", String(weekCount));

		for (let w = 0; w < weekCount; w++) {
			const colEl = grid.createDiv({ cls: "calp-hm-col" });
			for (let r = 0; r < 7; r++) {
				const day = weeks[w][r];
				if (day < rangeStart || day > rangeEnd) {
					colEl.createSpan({ cls: "calp-hm-cell is-empty" });
					continue;
				}

				const key = toDateKey(day);
				const dayFiles = filesByDay.get(key) ?? [];
				const count = dayFiles.length;
				const level = getLevel(count);
				const tooltip =
					count > 0
						? `${formatChineseDate(day)}：新建 ${count} 篇笔记`
						: `${formatChineseDate(day)}：无新建笔记`;

				const cell = colEl.createSpan({
					cls: `calp-hm-cell calp-hm-l${level}`,
					attr: {
						"aria-label": tooltip,
						"data-tooltip-position": "top",
					},
				});

				if (count > 0) {
					cell.addClass("is-clickable");
					cell.addEventListener("click", (event: MouseEvent) => {
						event.stopPropagation();
						this.openPopover(cell, day, dayFiles);
					});
				}
			}
		}

		// Footer fixed outside horizontal scroll so summary and legend always remain readable
		const footer = wrapper.createDiv({ cls: "calp-hm-footer" });
		const summaryText = fixedYear
			? `${fixedYear} 年共新建 ${totalCount} 篇笔记`
			: isPhoneLimited
				? `最近 ${phoneMonths} 个月共新建 ${totalCount} 篇笔记`
				: `过去一年共新建 ${totalCount} 篇笔记`;
		footer.createSpan({ cls: "calp-hm-summary", text: summaryText });

		const legend = footer.createDiv({ cls: "calp-hm-legend" });
		legend.createSpan({ cls: "calp-hm-legend-label", text: "少" });
		for (let lvl = 0; lvl <= 4; lvl++) {
			legend.createSpan({ cls: `calp-hm-cell calp-hm-l${lvl}` });
		}
		legend.createSpan({ cls: "calp-hm-legend-label", text: "多" });

		// Auto-scroll to the rightmost (most recent) weeks reliably across desktop & mobile WebViews
		let userInteracted = false;
		const markInteracted = () => {
			userInteracted = true;
			if (this.scrollCleanup) {
				this.scrollCleanup();
				this.scrollCleanup = null;
			}
		};
		scroll.addEventListener("touchstart", markInteracted, { passive: true, once: true });
		scroll.addEventListener("pointerdown", markInteracted, { passive: true, once: true });
		scroll.addEventListener("wheel", markInteracted, { passive: true, once: true });

		const scrollToEnd = () => {
			if (userInteracted || !scroll.isConnected || scroll.clientWidth === 0) {
				return;
			}
			const maxLeft = scroll.scrollWidth - scroll.clientWidth;
			if (maxLeft > 0) {
				scroll.scrollLeft = maxLeft;
			}
		};

		scrollToEnd();
		const rafIds: number[] = [];
		const timerIds: number[] = [];
		rafIds.push(
			window.requestAnimationFrame(() => {
				scrollToEnd();
				rafIds.push(window.requestAnimationFrame(scrollToEnd));
			})
		);
		for (const delay of [60, 180, 400]) {
			timerIds.push(window.setTimeout(scrollToEnd, delay));
		}

		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(() => {
				scrollToEnd();
			});
			observer.observe(scroll);
			observer.observe(board);
			timerIds.push(
				window.setTimeout(() => {
					if (observer) {
						observer.disconnect();
						observer = null;
					}
				}, 1200)
			);
		}

		this.scrollCleanup = () => {
			if (observer) {
				observer.disconnect();
				observer = null;
			}
			for (const id of rafIds) {
				window.cancelAnimationFrame(id);
			}
			for (const id of timerIds) {
				window.clearTimeout(id);
			}
		};
	}
}
