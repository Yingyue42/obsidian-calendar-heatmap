import { App, TFile, moment, normalizePath } from "obsidian";

interface DailyNotesConfig {
	folder: string;
	format: string;
	template: string;
}

interface InternalPluginsHost {
	internalPlugins?: {
		getPluginById?: (id: string) => {
			enabled?: boolean;
			instance?: {
				options?: {
					folder?: string;
					format?: string;
					template?: string;
				};
			};
		} | null;
	};
}

export function getDailyNotesConfig(app: App): DailyNotesConfig {
	const plugin = (app as unknown as InternalPluginsHost).internalPlugins?.getPluginById?.("daily-notes");
	const options = plugin?.enabled ? plugin.instance?.options : undefined;

	return {
		folder: options?.folder?.trim() || "",
		format: options?.format?.trim() || "YYYY-MM-DD",
		template: options?.template?.trim() || "",
	};
}

export function getDailyNotePath(app: App, date: Date): string {
	const { folder, format } = getDailyNotesConfig(app);
	const formatted = moment(date).format(format);
	const rawPath = folder ? `${folder}/${formatted}.md` : `${formatted}.md`;
	return normalizePath(rawPath);
}

export function getDailyNoteFile(app: App, date: Date): TFile | null {
	const abstractFile = app.vault.getAbstractFileByPath(getDailyNotePath(app, date));
	return abstractFile instanceof TFile ? abstractFile : null;
}

export function hasIncompleteTask(app: App, file: TFile): boolean {
	const listItems = app.metadataCache.getFileCache(file)?.listItems;
	if (!listItems || listItems.length === 0) {
		return false;
	}
	return listItems.some((item) => item.task === " ");
}

async function ensureParentFolder(app: App, filePath: string): Promise<void> {
	const slashIndex = filePath.lastIndexOf("/");
	if (slashIndex === -1) {
		return;
	}
	const folderPath = filePath.slice(0, slashIndex);
	if (app.vault.getAbstractFileByPath(folderPath)) {
		return;
	}
	const parts = folderPath.split("/");
	let current = "";
	for (const part of parts) {
		current = current ? `${current}/${part}` : part;
		if (!app.vault.getAbstractFileByPath(current)) {
			await app.vault.createFolder(current);
		}
	}
}

async function renderTemplateContent(
	app: App,
	templatePath: string,
	date: Date,
	format: string,
	title: string
): Promise<string> {
	if (!templatePath) {
		return "";
	}
	const normalized = normalizePath(templatePath);
	let templateFile = app.vault.getAbstractFileByPath(normalized);
	if (!(templateFile instanceof TFile) && !normalized.endsWith(".md")) {
		templateFile = app.vault.getAbstractFileByPath(`${normalized}.md`);
	}
	if (!(templateFile instanceof TFile)) {
		return "";
	}

	const raw = await app.vault.cachedRead(templateFile);
	const targetMoment = moment(date);
	const nowMoment = moment();

	return raw
		.replace(/\{\{title\}\}/gi, title)
		.replace(/\{\{date\}\}/gi, targetMoment.format(format))
		.replace(/\{\{date:([^}]+)\}\}/gi, (_, fmt: string) => targetMoment.format(fmt))
		.replace(/\{\{time\}\}/gi, nowMoment.format("HH:mm"))
		.replace(/\{\{time:([^}]+)\}\}/gi, (_, fmt: string) => nowMoment.format(fmt));
}

export async function openOrCreateDailyNote(
	app: App,
	date: Date,
	newTab: boolean
): Promise<TFile> {
	let file = getDailyNoteFile(app, date);
	if (!file) {
		const { format, template } = getDailyNotesConfig(app);
		const filePath = getDailyNotePath(app, date);
		await ensureParentFolder(app, filePath);
		const baseName = filePath.slice(filePath.lastIndexOf("/") + 1, -3);
		const content = await renderTemplateContent(app, template, date, format, baseName);
		file = await app.vault.create(filePath, content);
	}

	const leaf = app.workspace.getLeaf(newTab ? "tab" : false);
	await leaf.openFile(file);
	return file;
}
