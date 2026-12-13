<script lang="ts">
  const paths:Record<string,string> = {
    calendar:'M6 3v4m12-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 14h2m4 0h3m-9 3h2',
    check:'M4 13l5 5L20 6', close:'M6 6l12 12M18 6 6 18', plus:'M12 5v14M5 12h14',refresh:'M20 5v6h-6M4 19v-6h6M20 10A8.3 8.3 0 0 0 5 7m-1 7a8.3 8.3 0 0 0 15 3',info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.3',
    bike:'M9 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm13 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5.5 16 10 8l3 8H5.5ZM10 8h6l-3 8m5.5 0L15 5h-3M7 6h3',
    walk:'M15 4a1.7 1.7 0 1 1-3.4 0A1.7 1.7 0 1 1 15 4ZM5 12l3-4 5-1 3 5h3m-6-5-2 7 4 2 2 5m-6-7-2 4-4 3',
    meal:'M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12 0V3q-5 3-4 11h4',pill:'M5 19a4.5 4.5 0 0 1 0-6.4l7.6-7.6A4.5 4.5 0 0 1 19 11.4L11.4 19A4.5 4.5 0 0 1 5 19ZM9 9l6 6',
    expand:'M4 10V4h6M4 14v6h6M20 10V4h-6m6 10v6h-6',down:'M5 9l7 7 7-7',home:'M3 11l9-8 9 8v9h-6v-6H9v6H3z',list:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
    layers:'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
    sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
    desktop:'M4 4h16q1 0 1 2v10H3V6q0-2 1-2ZM12 16v4m-5 0h10',
    mobile:'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 19h2',
    up:'M6 14l6-6 6 6',grip:'M9 5v.2M9 12v.2M9 19v.2M15 5v.2M15 12v.2M15 19v.2',
    more:'M5 12h.2M12 12h.2M19 12h.2',
    minus:'M5 12h14',eye:'M2 12Q12 -2 22 12 12 26 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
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
