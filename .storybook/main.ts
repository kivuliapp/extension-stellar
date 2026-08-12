import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../src/ui/**/*.mdx", "../src/ui/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-a11y"],
  framework: {
    name: "@storybook/react-vite",
    options: {},
  },
  viteFinal: async (viteConfig) => {
    // The project vite config targets the MV3 extension build: strip crxjs (its plugins
    // are all named `crx:*`) and the extension html inputs — Storybook owns its entries.
    viteConfig.plugins = (viteConfig.plugins ?? [])
      .flat()
      .filter(
        (p) =>
          !(p && typeof p === "object" && "name" in p && String(p.name).startsWith("crx")),
      );
    if (viteConfig.build?.rollupOptions?.input) delete viteConfig.build.rollupOptions.input;
    return viteConfig;
  },
};

export default config;
