// Copyright (c) 2026 LFC Foundry. MIT License
// Right answers in meters, worked out with GeographicLib 2.3.0 (Charles Karney, MIT License), a different and more exact method
module.exports = [
  ["Detroit to Los Angeles",[-83.0458,42.3314],[-118.2437,34.0522],3191911.6079],
  ["Detroit to Grand Rapids",[-83.0458,42.3314],[-85.6712,42.9634],226443.426],
  ["Miami to Seattle",[-80.1918,25.7617],[-122.3321,47.6062],4400475.4358],
  ["Honolulu to Anchorage",[-157.8583,21.3069],[-149.9003,61.2181],4475724.5522],
  ["Guam to Honolulu, over the date line",[144.7937,13.4443],[-157.8583,21.3069],6125300.3521],
  ["two street corners",[-83.0458,42.3314],[-83.0461,42.3319],60.7951],
  ["a quarter of the equator",[0,0],[90,0],10018754.1714],
  ["pole to pole",[0,90],[0,-90],20003931.4586],
  ["exactly opposite",[-83.0458,42.3314],[96.9542,-42.3314],20003931.4586],
  ["nearly opposite",[0,0],[179.5,0.5],19936288.579],
  ["almost half the equator",[0,0],[179.7,0],19995624.89]
];
