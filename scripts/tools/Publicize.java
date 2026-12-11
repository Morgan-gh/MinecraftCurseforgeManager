// Copie d'un jar ou tout est public : sert uniquement a compiler (au lancement, les access transformers des mods font ce travail).
// Usage : java -cp asm.jar Publicize.java <entree.jar> <sortie.jar>
import org.objectweb.asm.*;
import java.io.*;
import java.util.zip.*;

public class Publicize {
    static int pub(int access) { return (access & ~(Opcodes.ACC_PRIVATE | Opcodes.ACC_PROTECTED)) | Opcodes.ACC_PUBLIC; }

    public static void main(String[] args) throws Exception {
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(args[0]));
             ZipOutputStream out = new ZipOutputStream(new FileOutputStream(args[1]))) {
            for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                String name = e.getName();
                if (!name.endsWith(".class") || name.endsWith("module-info.class")) continue;
                ClassWriter w = new ClassWriter(0);
                new ClassReader(in.readAllBytes()).accept(new ClassVisitor(Opcodes.ASM9, w) {
                    public void visit(int v, int a, String n, String s, String sup, String[] i) { super.visit(v, pub(a), n, s, sup, i); }
                    public void visitInnerClass(String n, String o, String i, int a) { super.visitInnerClass(n, o, i, pub(a)); }
                    public FieldVisitor visitField(int a, String n, String d, String s, Object v) { return super.visitField(pub(a), n, d, s, v); }
                    public MethodVisitor visitMethod(int a, String n, String d, String s, String[] x) { return super.visitMethod(pub(a), n, d, s, x); }
                }, 0);
                out.putNextEntry(new ZipEntry(name));
                out.write(w.toByteArray());
                out.closeEntry();
            }
        }
    }
}
