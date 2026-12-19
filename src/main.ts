import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { CalendarView, VIEW_TYPE_CALENDAR } from "./calendarView";
import { HeatmapRenderChild } from "./heatmap";

export interface CalendarPlusSettings {
	weekStart: 0 | 1;
	createdDateProperty: string;
	excludedFolders: string;
	phoneMonths: 3 | 6 | 12;
}

export const DEFAULT_SETTINGS: CalendarPlusSettings = {
	weekStart: 1,
	createdDateProperty: "created",
	excludedFolders: "",
	phoneMonths: 6,
};

export default class CalendarPlusPlugin extends Plugin {
	settings: CalendarPlusSettings = { ...DEFAULT_SETTINGS };
	private heatmapRefreshers = new Set<() => void>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(VIEW_TYPE_CALENDAR, (leaf) => new CalendarView(leaf, this));
		this.registerHoverLinkSource(VIEW_TYPE_CALENDAR, {
			display: "日历",
			defaultMod: true,
		});

		this.addRibbonIcon("calendar-days", "打开日历", () => {
			void this.activateCalendarView(true);
		});

		this.registerMarkdownCodeBlockProcessor("heatmap", (source, el, ctx) => {
			ctx.addChild(new HeatmapRenderChild(el, source, this));
		});

		this.addSettingTab(new CalendarPlusSettingTab(this.app, this));

		this.app.workspace.onLayoutReady(() => {
			if (this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR).length === 0) {
				void this.activateCalendarView(false);
			}
		});
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.refreshAllViews();
	}

	registerHeatmapRenderer(refresh: () => void): () => void {
		this.heatmapRefreshers.add(refresh);
		return () => {
			this.heatmapRefreshers.delete(refresh);
		};
	}

	private refreshAllViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR)) {
			if (leaf.view instanceof CalendarView) {
				leaf.view.refresh();
			}
		}
		for (const refresh of this.heatmapRefreshers) {
			refresh();
		}
	}

	async activateCalendarView(reveal: boolean): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_CALENDAR)[0];
		if (!leaf) {
			const rightLeaf = workspace.getRightLeaf(false);
			if (!rightLeaf) {
				return;
			}
			leaf = rightLeaf;
			await leaf.setViewState({ type: VIEW_TYPE_CALENDAR, active: reveal });
		}
		if (reveal) {
			void workspace.revealLeaf(leaf);
		}
	}
}

class CalendarPlusSettingTab extends PluginSettingTab {
	private plugin: CalendarPlusPlugin;

	constructor(app: App, plugin: CalendarPlusPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName("日历设置").setHeading();

		new Setting(containerEl)
			.setName("每周起始日")
			.setDesc("设置日历视图与热力图每周的第一天。日记路径、格式与模板自动读取核心「日记」插件配置。")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("1", "周一")
					.addOption("0", "周日")
					.setValue(String(this.plugin.settings.weekStart))
					.onChange(async (value) => {
						this.plugin.settings.weekStart = value === "0" ? 0 : 1;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl).setName("热力图设置").setHeading();

		new Setting(containerEl)
			.setName("手机端默认展示范围")
			.setDesc("手机端阅读留空的热力图代码块时默认展示的时间跨度（填写具体年份时不受此限制）。")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("3", "最近 3 个月")
					.addOption("6", "最近 6 个月")
					.addOption("12", "最近 1 年")
					.setValue(String(this.plugin.settings.phoneMonths))
					.onChange(async (value) => {
						this.plugin.settings.phoneMonths = value === "3" ? 3 : value === "12" ? 12 : 6;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("创建时间属性名")
			.setDesc("优先读取笔记 Frontmatter 中的该日期属性（如 created），未找到时回退至文件创建时间。")
			.addText((text) =>
				text
					.setPlaceholder("created")
					.setValue(this.plugin.settings.createdDateProperty)
					.onChange(async (value) => {
						this.plugin.settings.createdDateProperty = value.trim();
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("排除文件夹")
			.setDesc("不计入热力图统计的文件夹路径，每行一个（例如：Templates）。")
			.addTextArea((area) => {
				area
					.setPlaceholder("Templates\n附件")
					.setValue(this.plugin.settings.excludedFolders)
					.onChange(async (value) => {
						this.plugin.settings.excludedFolders = value;
						await this.plugin.saveSettings();
					});
				area.inputEl.rows = 3;
			});
	}
}
