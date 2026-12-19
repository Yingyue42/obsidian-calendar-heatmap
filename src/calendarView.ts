import { ItemView, Menu, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import { getDailyNoteFile, hasIncompleteTask, openOrCreateDailyNote } from "./dailyNotes";
import type CalendarPlusPlugin from "./main";

export const VIEW_TYPE_CALENDAR = "calendar-plus-view";

const WEEKDAYS_MON = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const WEEKDAYS_SUN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function formatDateKey(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export class CalendarView extends ItemView {
	private plugin: CalendarPlusPlugin;
	private displayYear: number;
	private displayMonth: number;
	private todayKey: string;
	private refreshTimer: number | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: CalendarPlusPlugin) {
		super(leaf);
		this.plugin = plugin;
		const now = new Date();
		this.displayYear = now.getFullYear();
		this.displayMonth = now.getMonth();
		this.todayKey = formatDateKey(now);
	}

	getViewType(): string {
		return VIEW_TYPE_CALENDAR;
	}

	getDisplayText(): string {
		return "日历";
	}

	getIcon(): string {
		return "calendar-days";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("calp-view-content");
		this.render();

		this.registerEvent(this.app.vault.on("create", () => this.scheduleRefresh()));
		this.registerEvent(this.app.vault.on("delete", () => this.scheduleRefresh()));
		this.registerEvent(this.app.vault.on("rename", () => this.scheduleRefresh()));
		this.registerEvent(this.app.metadataCache.on("changed", () => this.scheduleRefresh()));
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.scheduleRefresh()));

		this.registerInterval(
			window.setInterval(() => {
				const key = formatDateKey(new Date());
				if (key !== this.todayKey) {
					this.todayKey = key;
					this.render();
				}
			}, 60_000)
		);
	}

	async onClose(): Promise<void> {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
			this.refreshTimer = null;
		}
		this.contentEl.empty();
	}

	public refresh(): void {
		this.render();
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
		}
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.render();
		}, 120);
	}

	private shiftMonth(delta: number): void {
		const next = new Date(this.displayYear, this.displayMonth + delta, 1);
		this.displayYear = next.getFullYear();
		this.displayMonth = next.getMonth();
		this.render();
	}

	private goToday(): void {
		const now = new Date();
		this.displayYear = now.getFullYear();
		this.displayMonth = now.getMonth();
		this.todayKey = formatDateKey(now);
		this.render();
	}

	private openContextMenu(event: MouseEvent, date: Date, file: TFile | null): void {
		const menu = new Menu();
		if (file) {
			menu.addItem((item) =>
				item
					.setTitle("打开日记")
					.setIcon("file-text")
					.onClick(() => {
						void openOrCreateDailyNote(this.app, date, false);
					})
			);
			menu.addItem((item) =>
				item
					.setTitle("在新标签页打开")
					.setIcon("file-plus")
					.onClick(() => {
						void openOrCreateDailyNote(this.app, date, true);
					})
			);
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle("删除日记")
					.setIcon("trash")
					.onClick(() => {
						void this.app.fileManager.trashFile(file);
					})
			);
		} else {
			menu.addItem((item) =>
				item
					.setTitle("创建并打开日记")
					.setIcon("file-plus-2")
					.onClick(() => {
						void openOrCreateDailyNote(this.app, date, false);
					})
			);
			menu.addItem((item) =>
				item
					.setTitle("在新标签页创建")
					.setIcon("file-plus")
					.onClick(() => {
						void openOrCreateDailyNote(this.app, date, true);
					})
			);
		}
		menu.showAtMouseEvent(event);
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();

		const container = root.createDiv({ cls: "calp-calendar" });

		// Header: Month/Year on left, < 今天 > on right
		const header = container.createDiv({ cls: "calp-header" });
		const titleBox = header.createDiv({ cls: "calp-title" });
		titleBox.createSpan({ cls: "calp-month", text: `${this.displayMonth + 1}月` });
		titleBox.createSpan({ cls: "calp-year", text: String(this.displayYear) });

		const nav = header.createDiv({ cls: "calp-nav" });
		const prevBtn = nav.createEl("button", {
			cls: "calp-nav-btn",
			attr: { type: "button", "aria-label": "上个月" },
		});
		setIcon(prevBtn, "chevron-left");
		prevBtn.addEventListener("click", () => this.shiftMonth(-1));

		const todayBtn = nav.createEl("button", {
			cls: "calp-today-btn",
			text: "今天",
			attr: { type: "button", "aria-label": "回到今天" },
		});
		todayBtn.addEventListener("click", () => this.goToday());

		const nextBtn = nav.createEl("button", {
			cls: "calp-nav-btn",
			attr: { type: "button", "aria-label": "下个月" },
		});
		setIcon(nextBtn, "chevron-right");
		nextBtn.addEventListener("click", () => this.shiftMonth(1));

		// Weekday row
		const weekStart = this.plugin.settings.weekStart;
		const weekdays = weekStart === 1 ? WEEKDAYS_MON : WEEKDAYS_SUN;
		const weekdayRow = container.createDiv({ cls: "calp-weekdays" });
		for (const label of weekdays) {
			weekdayRow.createDiv({ cls: "calp-weekday", text: label });
		}

		// 6x7 date grid
		const grid = container.createDiv({ cls: "calp-grid" });
		const firstOfMonth = new Date(this.displayYear, this.displayMonth, 1);
		const offset = (firstOfMonth.getDay() - weekStart + 7) % 7;
		const startDate = new Date(this.displayYear, this.displayMonth, 1 - offset);
		const activeFilePath = this.app.workspace.getActiveFile()?.path ?? null;

		for (let i = 0; i < 42; i++) {
			const cellDate = new Date(
				startDate.getFullYear(),
				startDate.getMonth(),
				startDate.getDate() + i
			);
			const key = formatDateKey(cellDate);
			const isAdjacent = cellDate.getMonth() !== this.displayMonth;
			const isToday = key === this.todayKey;
			const file = getDailyNoteFile(this.app, cellDate);
			const isActive = file !== null && file.path === activeFilePath;
			const hasTask = file !== null && hasIncompleteTask(this.app, file);

			const cell = grid.createDiv({ cls: "calp-day" });
			if (isAdjacent) cell.addClass("is-adjacent");
			if (isToday) cell.addClass("is-today");
			if (isActive) cell.addClass("is-active");
			if (file) cell.addClass("has-note");

			cell.createSpan({ cls: "calp-day-num", text: String(cellDate.getDate()) });

			const dots = cell.createDiv({ cls: "calp-dots" });
			if (file) {
				dots.createSpan({ cls: "calp-dot calp-dot-solid" });
				if (hasTask) {
					dots.createSpan({ cls: "calp-dot calp-dot-hollow" });
				}
			}

			cell.addEventListener("click", (event: MouseEvent) => {
				void openOrCreateDailyNote(this.app, cellDate, event.ctrlKey || event.metaKey);
			});

			cell.addEventListener("auxclick", (event: MouseEvent) => {
				if (event.button === 1) {
					event.preventDefault();
					void openOrCreateDailyNote(this.app, cellDate, true);
				}
			});

			if (file) {
				cell.addEventListener("mouseover", (event: MouseEvent) => {
					this.app.workspace.trigger("hover-link", {
						event,
						source: VIEW_TYPE_CALENDAR,
						hoverParent: this,
						targetEl: cell,
						linktext: file.path,
					});
				});
			}

			cell.addEventListener("contextmenu", (event: MouseEvent) => {
				event.preventDefault();
				this.openContextMenu(event, cellDate, file);
			});
		}
	}
}
