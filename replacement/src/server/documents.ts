// Parameters $1 and $2 are the signed-in employee ID and role.
export const visibleDocuments = `(
  staff_id = $1
  or (type = 'POLICY' and staff_id is null)
  or $2 in ('HR', 'SUPER_ADMIN')
)`;