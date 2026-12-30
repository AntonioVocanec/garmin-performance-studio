<script lang="ts">
  let {name,size=18,stroke=1.8,filled=false}: {name:string;size?:number;stroke?:number;filled?:boolean}= $props();
  const paths:Record<string,string>={
    time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6.7V12l3.5 2',
    watch:'M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM10 2h4M12 2v3M18 8l2-2M12 14l3-4',
    pace:'M3 18a10 10 0 1 1 18 0M12 15l4-6M5 14h1M7 9l1 1M12 7v1M18 14h1M13 15a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
    power:'M13.5 2 4 14h7l-1 8 10-13h-7.5L13.5 2Z',
    height:'m2 19 7-14 4.5 9 3.5-7 5 12ZM6.5 10 9 12l2-2',
    info:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM12 11v5m0-9v.4',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18',
    pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    hand:'M9 12V5a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v4m0-2a1.5 1.5 0 0 1 3 0v3m0-1a1.5 1.5 0 0 1 3 0v3a7 7 0 0 1-7 7h-1c-2.6 0-4-1.6-5.8-4L4 13c-1-2 1-3 2-2l3 3v-2',
    run:'M16 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 16 4ZM5 11l2-4h5l4 4h4m-7-3-3 6 5 2 2 5M3 19h4l3-5',
    lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
    ruler:'M2 16 16 2l6 6L8 22Zm4-4 3 3m0-6 2 2m1-5 3 3m0-6 2 2',
    heart:'M12 21S2 14.5 2 8.5C2 3 9 1.8 12 6.6 15 1.8 22 3 22 8.5c0 6-10 12.5-10 12.5Z',
    fire:'M14 2c1 6-5 6-3 11 2.5-.7 4.5-3 5.5-5 7 6 3.2 14-4.2 14C4.6 22 1 13 7 7c-.3 2 0 3 1 3.8C7.2 6 12 4 14 2Z',
    oxygen:'M10 3v10c0 6-2 8-7 7-3-1 0-12 5-13M14 3v10c0 6 2 8 7 7 3-1 0-12-5-13',
    weight:'M2 10v4m20-4v4M8 12h8M5 6h2q1 0 1 1v10q0 1-1 1H5q-1 0-1-1V7q0-1 1-1Zm12 0h2q1 0 1 1v10q0 1-1 1h-2q-1 0-1-1V7q0-1 1-1Z',
    question:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM9.4 9a2.7 2.7 0 1 1 3.8 2.5Q12 12 12 13.5M12 16.7v.1',
    x:'M6 6l12 12M6 18 18 6',
    right:'m9 6 6 6-6 6',
    left:'M14 6 8 12l6 6',
    arrow:'M12 3v18M5 10l7-7 7 7',
    grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    compact:'M3 5h18v14H3ZM9 5v14m6 0V5',
    calculator:'M5 2h14v20H5Zm3 4h8v3H8Zm1 7h.2m2.8 0h.2m2.8 0h.2M9 17h.2m2.8 0h.2m2.8 0h.2',
    axes:'m3 17 6-6 4 4 8-10m-5 0h5v5'
  };
  const solid:Record<string,string>={
    heart:paths.heart,power:paths.power,fire:paths.fire,
    time:'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20ZM11 5v8l5 3 1-1.6-4-2.7V5z',
    watch:'M8 1h8v3H8Zm4 4a9 9 0 1 1-.01 0ZM11 7v7h2V7Zm6-1 2-2 2 2-2 2z',
    height:'M1 21 11 3h2l10 18H1ZM12 7l-4 7 3-1 2 1 3-1Z',
    ruler:'M2 16 16 2l6 6L8 22Zm3-3 3 3 1-1-3-3zm3-3 2 2 1-1-2-2zm3-3 3 3 1-1-3-3zm3-3 2 2 1-1-2-2z',
    weight:'M1 10h2V7h2v10H3v-3H1Zm5-5h3v6h6V5h3v14h-3v-6H9v6H6zm13 2h2v3h2v4h-2v3h-2z',
    pace:'M3 19a10.5 10.5 0 1 1 18 0Zm7-4a2 2 0 1 0 4 0l3-8-6 6ZM5 11h2V9H5Zm6-6v2h2V5Z'
  };
</script>
<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">{#if filled&&solid[name]}<path stroke="none" fill="currentColor" fill-rule="evenodd" d={solid[name]}/>{:else}<path d={paths[name]}/>{/if}</svg>
