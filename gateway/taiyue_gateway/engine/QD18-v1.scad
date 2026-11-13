// QD18-v1 -- millimetres; assembly reference, not print coordinates.
// part: "assembly", "receiver", "adapter". Keep male dimensions fixed.
part="assembly";
clearance=0.30;
$fn=64;
profile=[[-5,0],[5,0],[7,5],[-7,5]];
module channel(c=0, y0=-9, y1=9){
 translate([0,y1,0]) rotate([90,0,0]) linear_extrude(y1-y0)
   offset(delta=c) polygon(profile);
}
module pin_hole(){translate([-14,-3,2.5])rotate([0,90,0])cylinder(h=28,d=3.4);}
module receiver(c=clearance){
 difference(){
  translate([0,0,.2]) linear_extrude(10) offset(r=2) square([20,22],center=true);
  channel(c,-13.2,9);
  channel(c+.4,-13.2,-11.6);
  pin_hole();
 }
}
module adapter(){
 union(){
  translate([-9,-10,-3])cube([18,20,3.05]);
  difference(){channel();pin_hole();}
 }
}
// Attach custom handle below Z=-3 with >=.20 overlap into the mounting plate.
module personalized_handle(){
 union(){adapter();translate([0,0,-25])cylinder(h=22.2,d=14);}
}
if(part=="receiver")receiver();
else if(part=="adapter")adapter();
else {color("silver")receiver();color("steelblue")adapter();}
