<script lang="ts">
  /** L'éclat : l'étoile à quatre branches du logo, taillée comme un cristal. */
  let { size = 16 }: { size?: number } = $props();
  const id = $props.id();
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <defs
    ><linearGradient {id} x2="1" y2="1"
      ><stop stop-color="#8fe9ff" /><stop offset=".5" stop-color="#9a7bff" /><stop
        offset="1"
        stop-color="#ec5cac"
      /></linearGradient
    ></defs
  >
  <path d="M16 1Q18 14 31 16Q18 18 16 31Q14 18 1 16Q14 14 16 1Z" fill="url(#{id})" />
  <path d="M16 1Q18 14 31 16L16 16Z" fill="#fff" opacity=".45" /><path
    d="M16 31Q14 18 1 16L16 16Z"
    fill="#1b0f45"
    opacity=".28"
  />
</svg>
