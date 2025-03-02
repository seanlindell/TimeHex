export default function <P, C>({
  data,
  parentAccessor,  // Function to access parent object in each row
  childAccessor,   // Function to access child object in each row
  parentKeyField,  // Field name within parent object that uniquely identifies it
  childKeyField,   // Field name within child object that uniquely identifies it
  linkAccessor,    // Function to access the link object (optional, for filtering valid relationships)
}: {
  data: any[],
  parentAccessor: (row: any) => any,
  childAccessor: (row: any) => any | null,
  parentKeyField: string,
  childKeyField: string,
  linkAccessor?: (row: any) => any | null,
}): P[] {
  const parentsMap = new Map<any, P & { children: C[] }>();
  
  data.forEach(row => {
    const parent = parentAccessor(row);
    const child = childAccessor(row);
    const link = linkAccessor ? linkAccessor(row) : null;
    
    // Skip if parent is missing
    if (!parent) return;
    
    const parentKey = parent[parentKeyField];
    
    // Get or create parent entry
    if (!parentsMap.has(parentKey)) {
      // Clone the parent object and add empty children array
      parentsMap.set(parentKey, { ...parent, children: [] });
    }
    
    // Add child if it exists and there's a valid link or no link accessor was provided
    if (child && (!linkAccessor || link)) {
      const parentWithChildren = parentsMap.get(parentKey);
      const childKey = child[childKeyField];
      
      // Avoid duplicates
      if (parentWithChildren !== undefined && !parentWithChildren.children.some(c => child[childKeyField] === childKey)) {
        parentWithChildren.children.push({ ...child });
      }
    }
  });
  
  return Array.from(parentsMap.values());
}