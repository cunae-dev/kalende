<script lang="ts">
  import type { FieldErrors } from './field-errors';
  let { errors, field, prefix }: { errors: FieldErrors; field: string; prefix: string } = $props();
</script>

{#if errors.has(field)}
  <small class="error" id={`${prefix}-${field}-error`}>{errors.get(field)?.join(' ')}</small>
{/if}
