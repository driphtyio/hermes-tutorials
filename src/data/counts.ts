import { plugins } from './plugins';
import { skills } from './skills';
import { tools } from './tools';
import { providers } from './providers';
import { projects } from './projects';
import { hosting } from './hosting';

/**
 * Single source of truth for every "N plugins / N skills / …" claim on the site.
 * Import these instead of typing a number into page copy: the catalogs render
 * from the same arrays, so a hardcoded figure drifts the moment an entry is added.
 */
export const counts = {
	plugins: plugins.length,
	skills: skills.length,
	tools: tools.length,
	providers: providers.length,
	projects: projects.length,
	hosting: hosting.length,
};

export const countsText = {
	plugins: `${counts.plugins} plugins`,
	skills: `${counts.skills} skills`,
	tools: `${counts.tools} tools`,
	providers: `${counts.providers} providers`,
	toolsets: `${counts.tools} toolsets`,
};
