import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { fakeStellarAddress } from "../../services/fixtures";
import { MockWalletService } from "../../services/mock";
import { Contacts } from "./index";

const FRAME =
  "w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface";

/**
 * The SET-07 persona rows (Amara Okafor / Jordan), seeded through the real
 * saveContact path so add/edit/delete all stay interactive. listContacts
 * awaits the seeding, so the list never flashes empty first.
 */
class PersonaContactsMock extends MockWalletService {
  private seeded: Promise<void>;

  constructor() {
    super({ vault: "unlocked", scenario: "empty" });
    this.seeded = (async () => {
      await this.saveContact({
        label: "Amara Okafor",
        address: fakeStellarAddress("amara"),
        chain: "stellar",
      });
      await this.saveContact({
        label: "Jordan",
        address: fakeStellarAddress("jordan"),
        chain: "stellar",
        memo: "@jordan",
      });
    })();
  }

  override async listContacts() {
    await this.seeded;
    return super.listContacts();
  }
}

const meta = {
  title: "Screens/Contacts",
  component: Contacts,
} satisfies Meta<typeof Contacts>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Interactive with the Figma personas: open a row to edit or delete, or add a
 * contact (try a G address, a meta-address, or an @handle — the To field
 * verifies live).
 */
export const Default: Story = {
  decorators: [
    // Constructed per render (not at module scope) so every mount starts fresh.
    function PersonaFrame(Story) {
      return (
        <UiProvider service={new PersonaContactsMock()}>
          <div className={FRAME}>
            <Story />
            <Toaster />
          </div>
        </UiProvider>
      );
    },
  ],
};

/** No contacts yet — the ringed empty state invites the first one. */
export const Empty: Story = {
  decorators: [
    (S) => (
      <UiProvider vault="unlocked" scenario="empty">
        <div className={FRAME}>
          <S />
          <Toaster />
        </div>
      </UiProvider>
    ),
  ],
};

/** Every call rejects — the blocking banner with retry. */
export const Error: Story = {
  decorators: [
    (S) => (
      <UiProvider vault="unlocked" scenario="error">
        <div className={FRAME}>
          <S />
          <Toaster />
        </div>
      </UiProvider>
    ),
  ],
};
