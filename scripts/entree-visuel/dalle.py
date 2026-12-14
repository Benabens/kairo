"""La vraie capture de l'app posée sur une dalle, rendue par Cycles (option 3 de la connexion).
Lancé par rendre.sh : blender -b -P dalle.py -- <dossier des captures> <image de sortie> <réglages.json>"""
import bpy, math, sys, bmesh, json, os
from mathutils import Vector
D,OUT,CONF=sys.argv[sys.argv.index('--')+1:][:3]
D=os.path.join(os.path.abspath(D),'');a=json.load(open(CONF))
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.render.engine='CYCLES'
pr=bpy.context.preferences.addons['cycles'].preferences
pr.compute_device_type='METAL'; pr.get_devices()
for d in pr.devices: d.use=True
S.cycles.device='GPU'
S.cycles.samples=a.get('spp',96); S.cycles.use_denoising=True
S.render.resolution_x,S.render.resolution_y=a['res']; S.render.resolution_percentage=100
S.view_settings.view_transform=a.get('view','Standard'); S.view_settings.look='None'
S.view_settings.exposure=a.get('exp',0)
W=bpy.data.worlds.new('w'); S.world=W; W.use_nodes=True
W.node_tree.nodes['Background'].inputs[0].default_value=(0.0035,0.0042,0.010,1)
W.node_tree.nodes['Background'].inputs[1].default_value=1
def mat_ui(img,emit,coat):
    m=bpy.data.materials.new('ui');m.use_nodes=True;n=m.node_tree.nodes;l=m.node_tree.links
    b=n['Principled BSDF'];t=n.new('ShaderNodeTexImage');t.image=bpy.data.images.load(D+img);t.interpolation='Cubic';t.extension='EXTEND'
    l.new(t.outputs[0],b.inputs['Base Color']);l.new(t.outputs[0],b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value=emit
    b.inputs['Roughness'].default_value=.5;b.inputs['Specular IOR Level'].default_value=.15
    b.inputs['Coat Weight'].default_value=coat;b.inputs['Coat Roughness'].default_value=a.get('coatr',.12);b.inputs['Coat IOR'].default_value=1.4
    return m
def mat_edge():
    m=bpy.data.materials.new('edge');m.use_nodes=True;b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(.16,.17,.22,1);b.inputs['Metallic'].default_value=1;b.inputs['Roughness'].default_value=.22
    return m
edge=mat_edge()
def slab(name,w,h,r,t,mat,bev):
    bm=bmesh.new();v=[];N=24
    for cx,cy,a0 in((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
        for k in range(N+1):
            q=math.radians(a0+90*k/N);v.append(bm.verts.new((cx+r*math.cos(q),cy+r*math.sin(q),0)))
    f=bm.faces.new(v);f.normal_update()
    if f.normal.z<0:f.normal_flip()
    e=bmesh.ops.extrude_face_region(bm,geom=[f],use_keep_orig=True);
    for x in e['geom']:
        if isinstance(x,bmesh.types.BMVert):x.co.z-=t
    bm.normal_update()
    top=[x for x in bm.edges if all(abs(y.co.z)<1e-6 for y in x.verts)]
    if bev:bmesh.ops.bevel(bm,geom=top,offset=bev,segments=5,profile=.5,affect='EDGES')
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.normal_update();uv=bm.loops.layers.uv.new('u')
    for f in bm.faces:
        big=len(f.verts)>20 and f.normal.z>.9
        f.material_index=0 if big else 1;f.smooth=not big
        for lo in f.loops:lo[uv].uv=(lo.vert.co.x/w+.5,lo.vert.co.y/h+.5)
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free();me.materials.append(mat);me.materials.append(edge)
    o=bpy.data.objects.new(name,me);S.collection.objects.link(o);return o
root=bpy.data.objects.new('root',None);S.collection.objects.link(root);root.rotation_euler=(0,0,math.radians(a['rz']))
em=a.get('emit',.5);co=a.get('coat',.5)
base=slab('base',14.4,9.6,.2,.16,mat_ui('ui-base.png',em,co),.022);base.parent=root
# la carte « Meilleures offres », 643×369 à (273,107), soulevée
card=slab('card',6.43,3.69,.14,.07,mat_ui('ui-card.png',em*1.15,co),.014);card.parent=root
lift=a.get('lift',.75);card.location=(-7.2+2.73+3.215,4.8-1.07-1.845,lift)
if a.get('dead'):
    d=slab('dead',4.59,5.28,.14,.07,mat_ui('ui-dead.png',em,co),.014);d.parent=root;d.location=(-7.2+9.34+2.295,4.8-1.07-2.64,.07+a['dead'])
if a.get('floor'):
    m=bpy.data.materials.new('fl');m.use_nodes=True;b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*a['floor'],1);b.inputs['Roughness'].default_value=.55
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,a.get('fz',-3)));bpy.context.object.data.materials.append(m)
def area(loc,tgt,size,pw,col,sy=None):
    L=bpy.data.lights.new('a','AREA');L.energy=pw;L.color=col;L.size=size
    if sy:L.shape='RECTANGLE';L.size_y=sy
    o=bpy.data.objects.new('a',L);S.collection.objects.link(o);o.location=loc
    o.rotation_euler=(Vector(tgt)-Vector(loc)).to_track_quat('-Z','Y').to_euler();return o
for q in a['lights']:area(*q)
c=bpy.data.cameras.new('c');cam=bpy.data.objects.new('c',c);S.collection.objects.link(cam);S.camera=cam
c.lens=a.get('lens',50);cam.location=a['cam'];cam.rotation_euler=(Vector(a['tgt'])-Vector(a['cam'])).to_track_quat('-Z','Y').to_euler()
cam.rotation_euler.rotate_axis('Z',math.radians(a.get('roll',0)))
c.shift_x,c.shift_y=a.get('shift',(0,0))
bpy.context.view_layer.update()
foc=root.matrix_world@Vector(a['focus']);c.dof.use_dof=True
c.dof.focus_distance=(foc-cam.location).dot((Vector(a['tgt'])-Vector(a['cam'])).normalized());c.dof.aperture_fstop=a['f'];c.dof.aperture_blades=0
S.render.image_settings.file_format='PNG';S.render.image_settings.color_depth='16';S.render.filepath=os.path.abspath(OUT);bpy.ops.render.render(write_still=True)
