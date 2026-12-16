<script lang="ts">
  // Decorative illustration shared by the dashboard and the offline preview.
</script>

<svg viewBox="0 0 220 130" width="100%" aria-hidden="true" focusable="false"
  fill="none" stroke-linecap="round" stroke-linejoin="round">
  <defs>
    <linearGradient id="re-trail">
      <stop stop-color="#4dd8fa" stop-opacity="0"/>
      <stop offset="1" stop-color="#68efd1" stop-opacity=".85"/>
    </linearGradient>
    <linearGradient id="re-light" x1="0" y1="1" x2="1" y2="0">
      <stop stop-color="#13313e"/>
      <stop offset=".6" stop-color="#155563"/>
      <stop offset="1" stop-color="#348977"/>
    </linearGradient>
    <pattern id="re-stripe" width="3" height="3" patternUnits="userSpaceOnUse">
      <path d="M0 3 3 0" stroke="#7cf9de" stroke-width=".7"/>
    </pattern>
  </defs>

  <g stroke="url(#re-trail)">
    <path d="M33 26.1 126 26M11 45.1 103 45M50 55.1 116 55M2 68.1 105 68M10 90.1 43 90M70 101.1 146 101M46 124.1 192 124" opacity=".47"/>
    <path d="M83 18.1 136 18M45 31.1 113 31M27 50.1 94 50M13 75.1 89 75M13 82.1 46 82M106 113.1 150 113M116 127.1 179 127"/>
    <path d="M68 39.1 103 39M41 63.1 101 63M15 96.1 41 96M78 118.1 132 118" stroke-width="2"/>
  </g>
  <g stroke="#74e5ea" opacity=".42" stroke-width=".75">
    <path d="M89 14a68 68 0 0 1 36-12M171 17a68 68 0 0 1 16 81M102 113a68 68 0 0 1-13-7" stroke-dasharray="1 4"/>
    <path d="M190 41a68 68 0 0 1 5 27M199 62h-9m-61 47v-6m-3 3h6M72 20v-6m-3 3h6M180 98h20"/>
  </g>

  <!-- Far arm and push-off leg -->
  <g fill="#113442" stroke="#52c6df" stroke-width="1.25">
    <path d="M135 28Q142 29 145 38L151 47Q153 45 157 44L167 37L169 32L173 30L178 31L180 34L179 37L174 40L170 41L161 52Q157 56 151 58Q148 59 145 55L133 44Z"/>
    <path d="M111 62Q105 64 101 72L87 87Q81 84 73 84L58 82L55 78L51 78L47 82L46 88L41 95Q40 99 45 98L51 94L57 89L71 95Q81 99 91 98Q95 98 99 94L122 78Z"/>
  </g>
  <path fill="url(#re-stripe)" opacity=".6" d="M154 53L168 40L157 46L150 50ZM60 87L83 89L90 96L74 94Z"/>
  <g stroke="#60d9ef" stroke-width=".8">
    <path d="M138 36L150 52L155 51L169 39M167 37L170 41M172 34L176 33L179 35M175 37L178 36"/>
    <path d="M57 83L54 89L48 88M51 79L49 87L42 97M52 91L50 90M53 90L51 89M58 88L74 92L86 93L91 95L104 81"/>
  </g>

  <!-- Profile and vest -->
  <g fill="url(#re-light)" stroke="#97fbe0" stroke-width="1.45">
    <path d="M130 24Q138 22 139 16L137 12Q137 4 146 3Q154 2 157 9L156 13L158 17L155 18L153 23Q152 25 147 23L142 30L135 30Z"/>
    <path d="M109 62L114 50Q115 40 122 30Q126 24 135 22L142 27L144 36Q143 42 137 47L130 56L126 66Z"/>
  </g>
  <path fill="#102c38" stroke="#53c6d9" d="M139 16L136 12Q136 5 144 3Q152 1 157 7L154 10L146 10L145 14L142 13L141 17Z"/>
  <path stroke="#bafce6" stroke-width=".9" d="M153 14L155 14M144 17Q141 13 144 13L145 15M147 23L143 20M136 23L141 29L142 27M140 31Q141 38 135 42L127 45M135 46L126 48M126 53L133 51M112 57L127 61"/>
  <path fill="url(#re-stripe)" opacity=".78" d="M115 53L120 40L137 36L128 44L123 57L112 59Z"/>

  <!-- Lead leg and shoe -->
  <path fill="url(#re-light)" stroke="#9efbe0" stroke-width="1.45" d="M124 65Q140 67 152 74Q156 76 156 82Q160 86 160 94L164 111L159 115L149 98Q145 92 145 86L126 84L115 78Z"/>
  <path fill="#153442" stroke="#88eee0" stroke-width="1.3" d="M109 59L128 63L128 66L137 69L132 85L118 82L111 86L98 76L105 65Z"/>
  <path fill="url(#re-stripe)" d="M103 75L112 63L117 65L111 74L111 82ZM132 83L135 77L148 81L149 85ZM147 87L154 91L159 107L151 97Z"/>
  <path stroke="#83e4e6" stroke-width=".85" d="M106 64L126 68L134 71M112 83L117 77L127 80M136 72L149 78L151 82M150 85L155 83M154 87L161 108M155 108L162 105"/>
  <path fill="#206272" stroke="#aeffe4" stroke-width="1.4" d="M158 113L164 110L168 114L175 118L181 119Q184 121 181 123H169L155 120L154 117Z"/>
  <path stroke="#a9faec" d="M155 117L169 121L181 122M164 114L167 113M166 116L169 115M168 118L171 117"/>

  <!-- Near shoulder and forearm -->
  <path fill="url(#re-light)" stroke="#a2ffe2" stroke-width="1.55" d="M133 26Q126 24 120 31Q113 33 104 42Q101 45 105 49Q109 54 118 57L124 61L126 65L131 66L135 64L135 61L130 57L126 56L116 46L114 45L126 40Q134 40 137 33Q138 28 133 26Z"/>
  <path fill="url(#re-stripe)" d="M109 43L124 31L130 33L124 38ZM108 48L115 49L124 60L113 54Z"/>
  <path stroke="#81ead9" stroke-width=".9" d="M132 28Q125 28 124 33M121 35L114 39M114 45L110 45L109 47M123 54L120 58L123 60L125 56M130 60L134 62M129 62L133 64"/>
</svg>
