import type { Preview } from "@storybook/react-vite";
import React from "react";
import "../src/ui/tokens/theme.css";

const preview: Preview = {
  parameters: {
    layout: "centered",
    backgrounds: { disable: true },
    a11y: {
      // Fail CI-visible checks in the a11y panel; reviewed flow-by-flow.
      test: "error",
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
  globalTypes: {
    theme: {
      description: "Color theme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: ["dark", "light"],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "dark" },
  decorators: [
    (Story, ctx) => {
      document.documentElement.dataset.theme = ctx.globals.theme as string;
      document.body.style.background = "var(--surface)";
      document.body.style.color = "var(--text)";
      return <Story />;
    },
  ],
};

export default preview;
