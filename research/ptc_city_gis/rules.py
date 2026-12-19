"""Which City of Peachtree City GIS Cart Paths features may become cart paths in our map (no GIS libraries needed)."""
TYPES = {"Path", "Park", "Bridge", "Tunnel"}
def eligible(props):
    """public (PRIVATE is not Yes) and Type Path, Park, Bridge or Tunnel; parking lots, walking paths, road crossings and road entrances/exits are not"""
    return props.get("PRIVATE") != "Yes" and props.get("Type") in TYPES
