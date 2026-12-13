<script lang="ts">
  const paths:Record<string,string> = {
    moon:'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11ZM17 3v5m-2.5-2.5h5',
    bolt:'M13.5 2 4 14h7l-1 8 10-13h-7z',
    heart:'M3 9C1 3 9 1 12 6c3-5 11-3 9 3M5 15l7 6 7-6M2 12h6l2-4 3 8 2-4h7',
    pulse:'M2 12h5l3-9 4 18 3-9h5',
    sun:'M11 16a5 5 0 1 1 5-5M11 2v1m-9 8h1m1.5-6.5 1 1m11 0 1-1M7 21a3 3 0 0 1 0-6h1a5 5 0 0 1 9.5 0H19a3 3 0 0 1 0 6Z',
    run:'M14 4a1.7 1.7 0 1 1 3.4 0 1.7 1.7 0 1 1-3.4 0ZM4 10l3-3 6 1 3 4 4-1M13 8l-3 6 5 2 2 5M10 14l-3 4H2',
    drop:'M12 2C10 6 5 11 5 15a7 7 0 1 0 14 0c0-4-5-9-7-13ZM8 15a4 4 0 0 0 3 3',
    flag:'M5 21V4m0 1c5-5 9 4 15-1v9c-6 5-10-4-15 1',
    watch:'M8 5V2h8v3m0 14v3H8v-3M5 9a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4ZM12 8v4l3 1',
    graph:'M4 20V4m0 16h16M8 15l4-5 3 2 5-7',
    pen:'M3 21l5-1L21 7l-4-4L4 16ZM14 6l4 4M12 21h9',
    arrow:'M5 12h14m-6-6 6 6-6 6',
    left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7',
    wind:'M3 9h11a3 3 0 1 0-3-3M3 13h16a2.5 2.5 0 1 0-2-4M5 17h8a2.5 2.5 0 1 1-2 4',
    dial:'M3 17a10 10 0 1 1 18 0M12 14l5-6M6 11l1 1M9 7l1 2M4 20h16'
  };
  let {name,size=18}:{name:string;size?:number}=$props();
</script>
<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]}/></svg>
