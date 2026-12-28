<script lang="ts">
  import { AUTOMATION_IDS, profileAutomationId } from "./picker-ports.ts";
  import type { ProfileEntry } from "#src/tray/ports.ts";
  import type { PickerPorts } from "./picker-ports.ts";
  import { untrack } from "svelte";
  import { elementRef } from "winui-svelte";
  import type { ScrollViewer as NativeScrollViewer } from "winui-svelte/bindings/index";
  import {
    Border,
    Grid,
    HyperlinkButton,
    Image,
    InfoBar,
    RadioButton,
    ScrollViewer,
    StackPanel,
    TextBlock,
    Window
  } from "winui-svelte/components";
  import type { WindowHandle } from "winui-svelte/components";
  import { Backdrop, SizeUnit } from "winui-svelte/enums";
  import { SettingsCard } from "winui-svelte/settings";
  import { displayAreaOf, DockDisplay, exitApplication } from "winui-svelte/window";

  const WINDOW_WIDTH = 620;
  const MAXIMUM_HEIGHT = 900;
  const INITIAL_HEIGHT = 420;
  const RADIO_GROUP = "profile-list";
  const ONE_PROFILE_GLYPH = "";
  const AUTOMATIC_GLYPH = "";

  interface Props {
    ports: PickerPorts;
    iconPath: string;
    audit?: ((root: NativeScrollViewer) => void) | undefined;
  }

  const props: Props = $props();
  const ports = untrack(() => props.ports);
  const profilePort = ports.profiles;
  const identity = ports.identity;

  let profiles = $state.raw<readonly ProfileEntry[]>([]);
  let chosen = $state("");
  let isChoosable = $state(true);
  let windowHandle = $state<WindowHandle>();
  let maximumHeight = $state(MAXIMUM_HEIGHT);
  let isPlaced = false;
  const AUDIT_DELAY_MILLISECONDS = 2000;
  const page = elementRef<NativeScrollViewer>();

  $effect(() => {
    const { audit } = props;
    if (!audit) {
      return;
    }

    const timer = setTimeout(() => {
      if (page.current) {
        audit(page.current);
      }
    }, AUDIT_DELAY_MILLISECONDS);
    return () => clearTimeout(timer);
  });

  function build() {
    const list = profilePort.list();
    chosen = profilePort.settle(list);
    isChoosable = profilePort.isChoosable(list);
    profiles = isChoosable ? list : [];
  }

  function choose({ directory }: { directory: string }) {
    const isAlreadyChosen = chosen === directory;
    if (isAlreadyChosen) {
      return;
    }

    const isAutomatic = directory.length === 0;
    if (isAutomatic) {
      profilePort.clear();
    } else {
      profilePort.write(directory);
    }

    chosen = directory;
  }

  function workAreaOf(handle: WindowHandle) {
    return displayAreaOf({
      appWindow: handle.appWindow,
      display: DockDisplay.current
    }).workArea;
  }

  $effect(() => {
    const handle = windowHandle;
    if (!handle) {
      return;
    }

    const area = workAreaOf(handle);
    maximumHeight = Math.min(MAXIMUM_HEIGHT, area.height) / handle.scale;
  });

  function settlePlace(bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) {
    const handle = windowHandle;
    const isHeightFitted = bounds.height !== INITIAL_HEIGHT;
    const isWaiting = !handle || (!isPlaced && !isHeightFitted);
    if (isWaiting) {
      return;
    }

    const area = workAreaOf(handle);
    const centeredX = area.x + Math.floor((area.width - bounds.width) / 2);
    const centeredY = area.y + Math.floor((area.height - bounds.height) / 2);
    const x = isPlaced ? bounds.x : centeredX;
    const y = isPlaced ? bounds.y : centeredY;
    const clampedX = Math.max(area.x, Math.min(x, area.x + area.width - bounds.width));
    const clampedY = Math.max(area.y, Math.min(y, area.y + area.height - bounds.height));
    const isMoved = clampedX !== bounds.x || clampedY !== bounds.y;
    isPlaced = true;

    if (isMoved) {
      handle.appWindow.move({
        x: clampedX,
        y: clampedY
      });
    }
  }

  $effect(() => {
    const handle = windowHandle;
    if (!handle) {
      return;
    }

    return ports.focusRequests?.subscribe(() => {
      handle.restore();
      handle.bringToFront();
    });
  });

  build();
  $effect(() => {
    const watch = profilePort.watch(build);
    return () => watch?.close();
  });
</script>

<Window
  backdrop={Backdrop.acrylic}
  extendsIntoTitleBar
  height={INITIAL_HEIGHT}
  icon={props.iconPath}
  isMaximizable={false}
  isResizable={false}
  maxHeight={maximumHeight}
  onboundschanged={settlePlace}
  onclosed={exitApplication}
  sizeToContent="height"
  sizeUnit={SizeUnit.physical}
  title={identity.displayName}
  width={WINDOW_WIDTH}
  bind:handle={windowHandle}
>
  {#snippet titleBar()}
    <StackPanel class="title-bar">
      <Image class="title-icon" source={props.iconPath} />
      <TextBlock class="title-name caption">{identity.displayName}</TextBlock>
    </StackPanel>
  {/snippet}
  <ScrollViewer {@attach page.attach}>
    <StackPanel class="page">
      <TextBlock class="heading body-strong secondary-text">Edge profile</TextBlock>
      <InfoBar
        automationId={AUTOMATION_IDS.NOTICE}
        isClosable={false}
        isOpen={!isChoosable}
        message="Only one Edge profile has Copilot Journeys turned on, so that is the one the new tab reads."
        severity="Informational"
        title="Nothing to choose"
      />
      <StackPanel class="list" automationId={AUTOMATION_IDS.LIST}>
        {#if isChoosable}
          {@render row({
            id: AUTOMATION_IDS.AUTOMATIC,
            header: "Whichever profile I used last",
            description: "Follows Edge as you switch profiles",
            glyph: AUTOMATIC_GLYPH,
            directory: ""
          })}
          {#each profiles as profile (profile.directory)}
            {@render row({
              id: profileAutomationId(profile.directory),
              header: profile.name,
              description: profile.directory,
              glyph: ONE_PROFILE_GLYPH,
              directory: profile.directory
            })}
          {/each}
        {/if}
      </StackPanel>
      <TextBlock class="note caption secondary-text">
        Only profiles with Copilot Journeys turned on are listed - the others have nothing for the new tab to show.
      </TextBlock>
      <Grid class="footer">
        <StackPanel class="by">
          <TextBlock class="credit caption secondary-text">by</TextBlock>
          <HyperlinkButton
            class="author"
            automationId={AUTOMATION_IDS.AUTHOR}
            onclick={() => ports.shell.open(identity.authorUrl)}
          >Avi</HyperlinkButton>
        </StackPanel>
        <TextBlock class="version caption secondary-text" automationId={AUTOMATION_IDS.VERSION}>
          {identity.version}
        </TextBlock>
      </Grid>
    </StackPanel>
  </ScrollViewer>
</Window>

{#snippet row({ id, header, description, glyph, directory }: {
  id: string;
  header: string;
  description: string;
  glyph: string;
  directory: string;
})}
  <Border class="row" ontapped={() => choose({ directory })}>
    <SettingsCard {description} {header} headerIcon={glyph}>
      <RadioButton
        class="radio"
        automationId={id}
        automationName={header}
        groupName={RADIO_GROUP}
        isChecked={chosen === directory}
        onchecked={() => choose({ directory })}
      />
    </SettingsCard>
  </Border>
{/snippet}

<style>
  .title-bar {
    flex-direction: row;
    height: 40px;
    padding-left: 14px;
  }

  .title-icon {
    align-self: center;
    width: 16px;
    height: 16px;
  }

  .title-name {
    align-self: center;
    margin-left: 10px;
  }

  .page {
    gap: 4px;
    padding: 4px 16px;
    padding-bottom: 16px;
  }

  .heading {
    margin: 0 4px;
    margin-bottom: 2px;
  }

  .list {
    gap: 4px;
  }

  .note {
    margin: 10px 4px;
    margin-bottom: 0;
    text-wrap: wrap;
  }

  .row {
    animation: row-in 280ms ease-out both;
  }

  .radio {
    min-width: 0;
    pointer-events: none;
  }

  @keyframes row-in {
    from {
      opacity: 0;
      translate: 0 12px;
    }

    to {
      opacity: 1;
      translate: 0 0;
    }
  }

  .footer {
    grid-template-columns: 1fr auto;
    margin: 14px 4px;
    margin-bottom: 0;
  }

  .by {
    flex-direction: row;
    grid-column: 1;
    gap: 4px;
    align-self: center;
  }

  .credit,
  .version {
    align-self: center;
  }

  .version {
    grid-column: 2;
  }

  .author {
    padding: 0 2px;
  }
</style>
