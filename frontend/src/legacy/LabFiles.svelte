<script lang="ts">
  let {format, onremove}: {
    format: (value: number, precision: number) => string;
    onremove: (file: File) => void;
  } = $props();

  let files = $state.raw<readonly File[]>([]);
  let locked = $state(false);
  export function update(selection: readonly File[], disabled: boolean) {
    files = selection;
    locked = disabled;
  }
</script>

{#each files as file, index (file)}
  {@const mb = file.size >= 1024 * 1024}
  <div class="blood-lab-file-row">
    <span><b>Nalaz {index + 1}</b><small>{file.name} · {format(file.size / (mb ? 1048576 : 1024), 1)} {mb ? 'MB' : 'KB'}</small></span>
    <button type="button" data-remove-blood-file={index} aria-label={'Ukloni nalaz ' + (index + 1)}
      disabled={locked} onclick={() => onremove(file)}>Ukloni</button>
  </div>
{/each}
